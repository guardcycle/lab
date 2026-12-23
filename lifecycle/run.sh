#!/usr/bin/env bash
# Run from a reviewed lab checkout with a matching actions checkout beside it.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
node=docker.io/library/node:24.24.0-bookworm@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f
alpine=docker.io/library/alpine@sha256:5dda816445facf5f7282dc7689a333278834c74265ba25db2e2eb90509e3a9dd
php=docker.io/library/php@sha256:5773ad51c021843cfb14c27c52b65ac090eb246ff49e46431379dee1b4cefe9c
distribution=docker.io/library/registry@sha256:5632e29d4a6e320ed59c1a137df0eb5180f5902d27f737f7ff0e337b5c4efa04
for path in lifecycle projects/javascript/npm ../actions ../actions/src ../actions/action.yml \
            ../actions/src/change.mjs ../actions/src/promotion.mjs ../actions/src/fleet.mjs; do
  [[ -e $path && ! -L $path ]] || { echo "Missing or unsafe input: $path" >&2; exit 1; }
done
for image in "$node" "$alpine" "$php" "$distribution"; do
  docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image"
done

workers=()
registry=''
fpm=''
cron=''
out=$(mktemp -d "${TMPDIR:-/tmp}/guardcycle.XXXXXXXX")
cleanup() {
  if (( ${#workers[@]} )); then docker rm -f "${workers[@]}" >/dev/null || true; fi
  local id
  for id in "$fpm" "$cron" "$registry"; do
    if [[ -n $id ]]; then docker rm -f "$id" >/dev/null || true; fi
  done
  rm -rf -- "${out:?}"
}
trap cleanup EXIT
safe=(--pull never --read-only --cap-drop ALL --security-opt no-new-privileges)
isolated=("${safe[@]}" --network none --user 65534:65534)
tools=(docker run --rm "${safe[@]}" --user "$(id -u):$(id -g)" -w /tmp -e HOME=/tmp
  --tmpfs '/tmp:rw,noexec,nosuid,nodev,mode=1777' -v "$PWD/lifecycle:/demo:ro")
cycle() {
  "${tools[@]}" -i --network none -v "$out:/out:rw" -v "$PWD/projects/javascript/npm:/fixtures:ro" \
    -e GIT_AUTHOR_DATE=2026-03-10T12:00:00Z -e GIT_COMMITTER_DATE=2026-03-10T12:00:00Z \
    -v "$PWD/../actions/src:/engine:ro" -v "$PWD/../actions/action.yml:/action.yml:ro" \
    "$node" node /demo/cycle.mjs "$@"
}
client() {
  "${tools[@]}" --network "container:$registry" -v "$out:/out:ro" "$node" node /demo/registry.mjs "$@"
}

# Keep both the registry and its clients on an isolated loopback interface.
docker image save "$alpine" | cycle prepare "$alpine" base
registry=$(docker run -d "${isolated[@]}" --tmpfs /var/lib/registry:rw,noexec,nosuid,nodev,uid=65534,gid=65534,mode=0700,size=64m \
  -e REGISTRY_HTTP_ADDR=127.0.0.1:5000 "$distribution")
base=$(cycle verify base)
[[ $base =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1
client publish "$base"

# Probe the actual FPM pool through FastCGI without running application code.
ping_fpm() {
  docker exec -i "$fpm" php <<'PHP'
<?php
function frame($type, $body) {
    return pack('CCnnCC', 1, $type, 1, strlen($body), 0, 0) . $body;
}
$params = '';
foreach (['REQUEST_METHOD'=>'GET','SCRIPT_NAME'=>'/ping','SCRIPT_FILENAME'=>'/ping','REQUEST_URI'=>'/ping'] as $k=>$v) {
    $params .= chr(strlen($k)) . chr(strlen($v)) . $k . $v;
}
for ($attempt = 0; $attempt < 20; ++$attempt) {
    $socket = @stream_socket_client('tcp://127.0.0.1:9000', $errno, $error, 1);
    if ($socket) break;
    usleep(50000);
}
if (!$socket) exit(1);
stream_set_timeout($socket, 3);
fwrite($socket, frame(1, pack('nx6', 1)) . frame(4, $params) . frame(4, '') . frame(5, ''));
if (!str_contains(stream_get_contents($socket), "\r\n\r\npong")) exit(1);
echo "FPM ping=pong\n";
PHP
}
fpm=$(docker run -d "${isolated[@]}" --tmpfs /tmp:rw,noexec,nosuid,nodev --entrypoint sh "$php" -ec '
  printf "%s\n" "[global]" "error_log=/tmp/error.log" "[demo]" "listen=127.0.0.1:9000" \
    "pm=static" "pm.max_children=1" "ping.path=/ping" > /tmp/fpm.conf
  exec php-fpm -F -y /tmp/fpm.conf')
cron=$(docker create "${isolated[@]}" --label schedule=02:00 "$alpine" \
  sh -ec 'test "$(id -u)" = 65534; echo "cron uid=$(id -u) job=done"')
roles() {
  docker inspect -f '{{.Id}} {{.Image}} {{.State.Status}} {{.State.StartedAt}} {{.RestartCount}}' "$fpm" "$cron"
}
[[ $(docker inspect -f '{{.Image}} {{.State.Status}}' "$fpm") == "$(docker image inspect -f '{{.Id}}' "$php") running" ]] || exit 1
[[ $(docker inspect -f '{{.Image}} {{.State.Status}}' "$cron") == "$(docker image inspect -f '{{.Id}}' "$alpine") created" ]] || exit 1
original=$(roles)
ping_fpm

# Recheck the signature and fetch the approved bytes on every rollout, including rollback.
activate() {
  local variant=$1 digest=$2 verified loaded config observed i id
  shift 2
  verified=$(cycle verify "$variant")
  [[ $verified == "$digest" ]] || exit 1
  loaded=$(client pull "$digest" | docker image load -q)
  config=${loaded##* }
  [[ $config =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1
  observed=$(client observe "$digest" "$config")
  [[ $observed == "$digest" ]] || exit 1
  for i in "$@"; do
    if [[ -n ${workers[i]:-} ]]; then docker rm -f "${workers[i]}" >/dev/null; fi
    id=$(docker run -d "${isolated[@]}" --memory 32m --pids-limit 16 "$config")
    workers[i]=$id
    [[ $(docker exec "$id" sh -ec 'kill -0 1; cd /app; sha256sum -cs checksums; cat variant') == "$variant" ]] || exit 1
  done
}
phase() {
  local count=${2:-10}
  [[ $(roles) == "$original" ]] || exit 1
  docker inspect -f '{{.Id}} {{.Image}} {{.State.Running}}' "${workers[@]:0:count}" | cycle phase "$1"
}
activate base "$base" {0..9}
phase initial
# The patch is a new revision of the deployed commit, made after detection.
docker image save "$alpine" | cycle prepare "$alpine" candidate
candidate=$(cycle verify candidate)
[[ $candidate =~ ^sha256:[a-f0-9]{64}$ && $base != "$candidate" ]] || exit 1
client publish "$candidate"
activate candidate "$candidate" {0..8}
phase partial
phase lost 9
activate base "$base" 0
phase rollback
activate candidate "$candidate" 0 9
phase final
ping_fpm

# Simulate the clock only. Start the unchanged scheduled container once.
schedule=$(docker inspect -f '{{index .Config.Labels "schedule"}}' "$cron")
for clock in 01:59 02:00; do
  if [[ $clock == "$schedule" ]]; then docker start -a "$cron"; fi
done
[[ $(docker inspect -f '{{.State.Status}} {{.State.ExitCode}}' "$cron") == 'exited 0' ]]

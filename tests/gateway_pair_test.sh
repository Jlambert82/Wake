#!/bin/bash
# Tests the Wake Gateway's screen-setup drop box (/wake-pair/) and /wake-ping with real nginx + njs
# and a pretend Home Assistant. Needs root, nginx, its njs module, python3, curl, openssl.
#   Ubuntu/Debian: apt-get install nginx libnginx-mod-http-js
#   bash tests/gateway_pair_test.sh          run the checks
#   bash tests/gateway_pair_test.sh --keep   ...and leave the gateway running at https://wake.local
#                                            (127.0.0.1) for tests/screen_test.py
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
T=/tmp/wake-gw-test; mkdir -p "$T"
cat > "$T/fake_ha.py" <<'PY'
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        ok = self.headers.get("Authorization") in ("Bearer good", "Bearer demo")
        self.send_response(200 if ok else 401); self.end_headers()
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", 18123), H).serve_forever()
PY
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout "$T/key.pem" -out "$T/cert.pem" \
    -days 30 -subj "/CN=wake.local" -addext "subjectAltName=DNS:wake.local" 2>/dev/null
cp "$REPO/wake-gateway/rootfs/etc/nginx/wake_pair.js" /etc/nginx/wake_pair.js
sed -e "s#%%CERT%%#$T/cert.pem#g" -e "s#%%KEY%%#$T/key.pem#g" -e "s#%%UPSTREAM%%#127.0.0.1:18123#g" -e "s#%%HSTS%%##g" -e "s#%%VERSION%%#test#g" \
    "$REPO/wake-gateway/rootfs/etc/nginx/nginx.conf.tmpl" > /etc/nginx/nginx.conf
[[ -e /proc/net/if_inet6 ]] || sed -i '/listen \[::\]/d' /etc/nginx/nginx.conf
printf 'proxy_set_header Host $host;\nproxy_set_header X-Forwarded-For "";\n' > /etc/nginx/forward.conf
mkdir -p /var/www && rm -rf /var/www/wake && ln -s "$REPO/wake-gateway/www" /var/www/wake
pkill -f "fake_ha.py"; nginx -s stop 2>/dev/null; sleep 0.5
python3 "$T/fake_ha.py" >/dev/null 2>&1 & sleep 0.3
nginx -t -q && nginx || exit 1

C() { curl -sk --noproxy '*' --resolve wake.local:443:127.0.0.1 "$@"; }
code() { C -o /dev/null -w '%{http_code}' "$@"; }
U=https://wake.local; ID=ABCDEFGHIJKLMNOPQRSTUV; BOX=$(printf 'x%.0s' $(seq 60)); FAIL=0
is() { if [[ "$2" == "$3" ]]; then echo "PASS $1"; else echo "FAIL $1 (got $2, wanted $3)"; FAIL=1; fi; }
is "nothing waiting yet" "$(code $U/wake-pair/$ID)" 404
is "no sign-in can't leave a box" "$(code -X POST --data-binary $BOX $U/wake-pair/$ID)" 401
is "a bad sign-in can't either" "$(code -H 'Authorization: Bearer nope' -X POST --data-binary $BOX $U/wake-pair/$ID)" 401
is "a signed-in phone can" "$(code -H 'Authorization: Bearer good' -X POST --data-binary $BOX $U/wake-pair/$ID)" 204
is "the screen gets it" "$(C $U/wake-pair/$ID)" "$BOX"
is "only once" "$(code $U/wake-pair/$ID)" 404
is "short codes are refused" "$(code $U/wake-pair/short)" 404
is "odd content is refused" "$(code -H 'Authorization: Bearer good' -X POST --data-binary 'a b <c>' $U/wake-pair/$ID)" 400
is "big content is refused" "$(code -H 'Authorization: Bearer good' -X POST --data-binary "$(printf 'y%.0s' $(seq 5000))" $U/wake-pair/$ID)" 413
is "other methods are refused" "$(code -X PUT $U/wake-pair/$ID)" 403
is "the sign-in check isn't reachable" "$(code $U/wake-pair-check)" 404
is "ping: hub up" "$(code -H 'Authorization: Bearer good' $U/wake-ping)" 401
is "ping: readable from the screen's own page" "$(C -D - -o /dev/null $U/wake-ping | grep -ci '^access-control-allow-origin: \*')" 1
pkill -f "$T/fake_ha.py"; sleep 0.3
is "ping: hub down" "$(code $U/wake-ping)" 503
if [[ "${1:-}" == "--keep" ]]; then (python3 "$T/fake_ha.py" >/dev/null 2>&1 &); echo "Gateway left running."; else nginx -s stop; fi
exit $FAIL

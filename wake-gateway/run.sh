#!/usr/bin/with-contenv bashio
# Wake Gateway start-up: pick the certificate, fill in the settings, start nginx.
set -euo pipefail

CERTFILE="/ssl/$(bashio::config 'certfile')"
KEYFILE="/ssl/$(bashio::config 'keyfile')"
# Home Assistant's own port: 8123 on older hubs, 80 on new ones (since 2026.8).
HA_PORT="$(bashio::core.port 2>/dev/null || true)"
[[ "$HA_PORT" =~ ^[0-9]+$ ]] || HA_PORT=8123
UPSTREAM="${WAKE_UPSTREAM:-homeassistant:${HA_PORT}}"
FORWARD_CONF="${WAKE_FORWARD_CONF:-/etc/nginx/forward.conf}"
HSTS=""

if [[ -f "$CERTFILE" && -f "$KEYFILE" ]]; then
    bashio::log.info "Using your certificate: ${CERTFILE}"
    if bashio::config.true 'hsts'; then
        HSTS='add_header Strict-Transport-Security "max-age=31536000" always;'
    fi
else
    # No certificate yet: make one for this hub and keep it, so the app only has to trust it once.
    CERTFILE="/data/wake-selfsigned.crt"
    KEYFILE="/data/wake-selfsigned.key"
    # The names and addresses the certificate should cover. If they change (a new IP
    # address, or a name added in the options), a new certificate is made.
    SAN="DNS:wake.local,DNS:homeassistant.local,DNS:homeassistant"
    for name in $(bashio::config 'hostnames'); do
        if [[ "$name" =~ ^[0-9.]+$ ]]; then SAN="${SAN},IP:${name}"; else SAN="${SAN},DNS:${name}"; fi
    done
    for addr in $(bashio::network.ipv4_address 2>/dev/null || true); do
        SAN="${SAN},IP:${addr%%/*}"
    done
    if [[ ! -f "$CERTFILE" || "$(cat /data/wake-selfsigned.san 2>/dev/null)" != "$SAN" ]]; then
        bashio::log.info "Making a private certificate for this hub (${SAN})."
        openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
            -keyout "$KEYFILE" -out "$CERTFILE" -days 825 -sha256 \
            -subj "/CN=Wake hub" -addext "subjectAltName=${SAN}" \
            -addext "extendedKeyUsage=serverAuth" -addext "basicConstraints=critical,CA:FALSE" 2>/dev/null
        chmod 600 "$KEYFILE"
        echo "$SAN" > /data/wake-selfsigned.san
    fi
    bashio::log.warning "Using a private certificate. Browsers will ask you to trust it once."
    bashio::log.warning "For no warning, put a real certificate in /ssl (Let's Encrypt or DuckDNS add-on)."
fi

sed -e "s#%%CERT%%#${CERTFILE}#g" \
    -e "s#%%KEY%%#${KEYFILE}#g" \
    -e "s#%%UPSTREAM%%#${UPSTREAM}#g" \
    -e "s#%%HSTS%%#${HSTS}#g" \
    -e "s#%%VERSION%%#$(bashio::addon.version | tr -cd '0-9A-Za-z.-')#g" \
    /etc/nginx/nginx.conf.tmpl > /etc/nginx/nginx.conf

# Does Home Assistant trust the gateway to say who each visitor is?
#   "forward": yes (Trust X-Forwarded-For is on), so pass on each visitor's address.
#   "plain":   no, so send no address. Home Assistant then accepts every request,
#              and sees them all as coming from the gateway.
# Nothing has to be set up in Home Assistant for Wake to work either way.
detect_mode() {
    local code
    code="$(curl -s -o /dev/null -m 5 -w '%{http_code}' -H 'X-Forwarded-For: 203.0.113.9' "http://${UPSTREAM}/api/" || true)"
    case "$code" in
        400) echo plain ;;
        401|200|403) echo forward ;;
        *) echo unknown ;;
    esac
}

write_forward() {
    if [[ "$1" == forward ]]; then
        cat > "$FORWARD_CONF" <<'CONF'
proxy_set_header Host $host;
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Forwarded-Proto https;
proxy_set_header X-Forwarded-Host $host;
proxy_set_header X-Real-IP $remote_addr;
CONF
    else
        cat > "$FORWARD_CONF" <<'CONF'
proxy_set_header Host $host;
proxy_set_header X-Forwarded-For "";
proxy_set_header X-Forwarded-Proto "";
proxy_set_header X-Forwarded-Host "";
proxy_set_header X-Real-IP "";
CONF
    fi
}

explain_mode() {
    if [[ "$1" == forward ]]; then
        bashio::log.info "Home Assistant trusts the gateway: it sees each visitor's own address."
    else
        bashio::log.info "Home Assistant doesn't trust the gateway yet, so it isn't told visitors' addresses. Wake works normally."
        bashio::log.info "Optional: in Home Assistant, Settings > System > Network > HTTP server > Reverse proxy, turn on Trust X-Forwarded-For and add 172.30.32.0/23."
    fi
}

# Wait up to 2 minutes for Home Assistant, then pick a mode. Until it answers, send no
# addresses: that works whatever Home Assistant's settings are.
MODE=unknown
for _ in $(seq 1 24); do
    MODE="$(detect_mode)"
    [[ "$MODE" != unknown ]] && break
    sleep 5
done
[[ "$MODE" == unknown ]] && { bashio::log.warning "Home Assistant isn't answering yet on ${UPSTREAM}. Starting anyway."; MODE=plain; }
write_forward "$MODE"
explain_mode "$MODE"

nginx -t
bashio::log.info "Wake Gateway is running on https://<your hub>/ (Home Assistant on port ${HA_PORT})"
nginx -g 'daemon off;' &
NGINX_PID=$!

# Keep checking once a minute: if someone changes Home Assistant's settings,
# switch modes without a restart. If nginx stops, stop too, so the watchdog restarts us.
while kill -0 "$NGINX_PID" 2>/dev/null; do
    sleep "${WAKE_CHECK_SECONDS:-60}" &
    wait $! || true
    kill -0 "$NGINX_PID" 2>/dev/null || break
    NEW="$(detect_mode)"
    if [[ "$NEW" != unknown && "$NEW" != "$MODE" ]]; then
        MODE="$NEW"
        write_forward "$MODE"
        explain_mode "$MODE"
        nginx -s reload
    fi
done
wait "$NGINX_PID"
exit 1

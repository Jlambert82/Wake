#!/usr/bin/with-contenv bashio
# Wake Gateway start-up: pick the certificate, fill in the settings, start nginx.
set -euo pipefail

CERTFILE="/ssl/$(bashio::config 'certfile')"
KEYFILE="/ssl/$(bashio::config 'keyfile')"
UPSTREAM="${WAKE_UPSTREAM:-homeassistant:8123}"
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
    /etc/nginx/nginx.conf.tmpl > /etc/nginx/nginx.conf

# Wait for Home Assistant to be reachable by name before starting.
for _ in $(seq 1 60); do
    getent hosts "${UPSTREAM%%:*}" >/dev/null 2>&1 && break
    sleep 2
done

nginx -t
bashio::log.info "Wake Gateway is running on https://<your hub>/"
exec nginx -g 'daemon off;'

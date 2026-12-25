ARG BUILD_FROM
FROM ${BUILD_FROM}

RUN apk add --no-cache nginx nginx-mod-http-js openssl curl

COPY rootfs/etc/nginx/nginx.conf.tmpl /etc/nginx/nginx.conf.tmpl
COPY rootfs/etc/nginx/wake_pair.js /etc/nginx/wake_pair.js
COPY www /var/www/wake
COPY run.sh /run.sh
RUN chmod a+x /run.sh && chmod -R a-w /var/www/wake

CMD [ "/run.sh" ]

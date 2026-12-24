ARG BUILD_FROM
FROM ${BUILD_FROM}

RUN pip install --no-cache-dir aiohttp==3.10.10

COPY wake_setup.py /wake_setup.py
COPY chime.mp3 /chime.mp3
CMD ["/usr/bin/with-contenv", "python3", "-u", "/wake_setup.py"]

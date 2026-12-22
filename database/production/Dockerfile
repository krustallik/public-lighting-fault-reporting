FROM postgis/postgis:16-3.6@sha256:d07ce3f06f657b6516c7511412232e97174d7e9dcf4c9fe520109b682b44a201
LABEL org.public-lighting.application="db"
# The published image lags behind the security fixes of its Debian and PostgreSQL packages.
# PostGIS stays at the version of the image: its library and its scripts must match.
RUN apt-mark hold postgresql-16-postgis-3 postgresql-16-postgis-3-scripts \
  && apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*

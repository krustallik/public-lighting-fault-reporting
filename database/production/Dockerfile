FROM postgis/postgis:16-3.7@sha256:7c8b8ae51a120441fc62a8ff5a3109dd9d8f5f118394092b43d35615bc42bfbf
LABEL org.public-lighting.application="db"
# The published image lags behind the security fixes of its Debian and PostgreSQL packages.
# PostGIS stays at the version of the image: its library and its scripts must match.
RUN apt-mark hold postgresql-16-postgis-3 postgresql-16-postgis-3-scripts \
  && apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*

FROM postgis/postgis:18-3.6@sha256:4a43e3c3e5d55b9208240fc71db543b79c638766280c625a425bd0a2390989c4
LABEL org.public-lighting.application="db"
# The published image lags behind the security fixes of its Debian and PostgreSQL packages.
# PostGIS stays at the version of the image: its library and its scripts must match.
RUN apt-mark hold postgresql-16-postgis-3 postgresql-16-postgis-3-scripts \
  && apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*

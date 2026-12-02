#!/usr/bin/env bash
# Shared Debian CLI & Data Platform toolkit installed into every TaskLattice Relay Agent image.
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get install -y --no-install-recommends \
  bash \
  ca-certificates \
  curl \
  wget \
  git \
  ripgrep \
  fd-find \
  tree \
  file \
  less \
  patch \
  diffutils \
  unzip \
  zip \
  tar \
  gzip \
  bzip2 \
  xz-utils \
  rsync \
  make \
  openssh-client \
  dnsutils \
  netcat-openbsd \
  iputils-ping \
  jq \
  miller \
  sqlite3 \
  postgresql-client

if [ -x /usr/bin/fdfind ] && [ ! -e /usr/local/bin/fd ]; then
  ln -s /usr/bin/fdfind /usr/local/bin/fd
fi

rm -rf /var/lib/apt/lists/*

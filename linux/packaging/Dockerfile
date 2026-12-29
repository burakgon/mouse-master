# Where the one file for Linux is made: an old system, so that it runs on every newer one.
FROM ubuntu:22.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update -q && apt-get install -y -q --no-install-recommends \
      build-essential ca-certificates curl libudev-dev libwebkit2gtk-4.1-dev pkg-config rsync squashfs-tools xz-utils \
  && rm -rf /var/lib/apt/lists/*
ARG NODE=v26.15.1 RUST=1.101.0
RUN curl -fsSL "https://nodejs.org/dist/$NODE/node-$NODE-linux-$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/').tar.xz" \
      | tar -xJ -C /usr/local --strip-components=1 --exclude='*.md'
ENV RUSTUP_HOME=/opt/rust CARGO_HOME=/opt/rust PATH=/opt/rust/bin:$PATH
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain $RUST --component clippy,rustfmt --no-modify-path \
  && chmod -R a+rwX /opt/rust

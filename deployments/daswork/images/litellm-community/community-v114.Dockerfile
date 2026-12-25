FROM ghcr.io/astral-sh/uv@sha256:93e25c54876defa4e0d9d0fe31d653a0a7f4da109133fa22f32227c4b1a9708e AS runtime-base
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources && \
    apt-get -o Acquire::Retries=2 update && \
    apt-get install --yes --no-install-recommends libatomic1=14.2.0-19 && \
    rm -rf /var/lib/apt/lists/*

FROM runtime-base AS node
ADD --checksum=sha256:5c063e46bab0fbc1c17cc445d7ff129cbdcd0471be6ed83b6ab864f8143bc864 \
    https://nodejs.org/dist/v26.13.1/node-v26.13.1-linux-x64.tar.xz /tmp/node.tar.xz
RUN python - <<'PY'
import tarfile

root = 'node-v26.13.1-linux-x64/'
with tarfile.open('/tmp/node.tar.xz') as archive:
    members = [item for item in archive if item.name in (root + 'bin/node', root + 'bin/npm')
               or item.name.startswith(root + 'lib/node_modules/npm/')]
    archive.extractall('/opt/node', members=members, filter='data')
PY
RUN /opt/node/node-v26.13.1-linux-x64/bin/node --version

FROM runtime-base AS wheels
ADD --checksum=sha256:7404d1d12086024416c90458cfda910bbc4822f6d35de9cf4fd2667cd6ff2d0c \
    https://files.pythonhosted.org/packages/3e/db/d44f54960310fc4e53899b2b848da6fffef1fb48fc9cccc7605881aeb37c/litellm-1.114.2-cp310-abi3-manylinux_2_28_x86_64.whl /build/litellm.whl
ADD --checksum=sha256:3d837555e2dc7709f6c67ec22f32a02fc206431a140e9ec589b318546e52747d \
    https://files.pythonhosted.org/packages/92/d7/e35a8bd856ae05c4ca0196fb7d6295df23063c89837786f1aa9fb900fc80/litellm_proxy_extras-0.4.126.post2-py3-none-any.whl /build/extras.whl
COPY prepare-wheel.py /build/prepare-wheel.py
COPY baseline/ /build/baseline/
COPY patched/ /build/patched/
RUN python /build/prepare-wheel.py /build/litellm.whl \
    /wheels/litellm-1.114.2-cp310-abi3-manylinux_2_28_x86_64.whl /build/baseline /build/patched
COPY extras-baseline/ /build/extras-baseline/
COPY extras-patched/ /build/extras-patched/
COPY extras-added/ /build/extras-added/
RUN python /build/prepare-wheel.py /build/extras.whl \
    /wheels/litellm_proxy_extras-0.4.126.post2-py3-none-any.whl /build/extras-baseline /build/extras-patched /build/extras-added

FROM scratch AS python-packages

FROM runtime-base AS builder
RUN apt-get -o Acquire::Retries=2 update && \
    apt-get install --yes --no-install-recommends g++-14=14.2.0-19 libc6-dev && \
    rm -rf /var/lib/apt/lists/*
ARG USE_WHEELHOUSE
ENV UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never UV_HTTP_TIMEOUT=180 UV_CONCURRENT_DOWNLOADS=4 \
    CC=/usr/bin/gcc-14 CXX=/usr/bin/g++-14 PATH="/app/.venv/bin:${PATH}"
COPY requirements.txt /build/requirements.txt
RUN --mount=type=cache,target=/root/.cache/uv --mount=type=bind,from=python-packages,target=/packages \
    uv venv --python python3.13 /app/.venv && \
    uv pip install ${USE_WHEELHOUSE:+--no-index --offline --find-links /packages} --python /app/.venv/bin/python --no-deps --require-hashes -r /build/requirements.txt

COPY --from=node /opt/node/node-v26.13.1-linux-x64/ /opt/node/
COPY schema.prisma /app/schema.prisma
RUN PATH="/opt/node/bin:${PATH}" HOME=/opt/prisma XDG_CACHE_HOME=/opt/prisma/.cache PRISMA_BINARY_CACHE_DIR=/opt/prisma/binaries \
    prisma generate --schema=/app/schema.prisma

COPY --from=wheels /wheels/ /wheels/
RUN uv pip install --python /app/.venv/bin/python --no-deps /wheels/*.whl
COPY extension/ /build/extension/
RUN --mount=type=cache,target=/root/.cache/uv --mount=type=bind,from=python-packages,target=/packages \
    if [ -f /build/extension/pyproject.toml ]; then \
        set -- ${USE_WHEELHOUSE:+--no-index --offline --find-links /packages} --python /app/.venv/bin/python --no-deps; \
        uv pip install "$@" --require-hashes -r /build/extension/requirements.txt && \
        uv pip install "$@" /build/extension; \
    fi

FROM runtime-base AS runtime
WORKDIR /app
ENV PATH="/app/.venv/bin:${PATH}" \
    PRISMA_BINARY_CACHE_DIR=/opt/prisma/binaries \
    PRISMA_CLI_PATH=/opt/prisma/binaries/node_modules/.bin/prisma \
    PRISMA_CLI_QUERY_ENGINE_TYPE=binary \
    PRISMA_OFFLINE_MODE=true
COPY --from=node /opt/node/node-v26.13.1-linux-x64/bin/node /usr/local/bin/node
COPY --from=builder /app/.venv /app/.venv
COPY --from=builder /app/schema.prisma /app/schema.prisma
COPY --from=builder /opt/prisma /opt/prisma
RUN chmod -R a+rX /opt/prisma && \
    test -x "$PRISMA_CLI_PATH" && \
    python -c "from prisma.client import BINARY_PATHS; assert BINARY_PATHS.query_engine and all(p.startswith('/opt/prisma/') for p in BINARY_PATHS.query_engine.values())"
COPY dashboard/ /app/.venv/lib/python3.13/site-packages/litellm/proxy/_experimental/out/
EXPOSE 4000/tcp
ENTRYPOINT ["litellm"]
CMD ["--port", "4000"]

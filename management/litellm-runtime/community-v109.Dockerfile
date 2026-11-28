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
ADD --checksum=sha256:1c8b4dd671fa0cd0850aa751678704ff77e595fb1e6085b2dc3be39ee19bdaaf \
    https://files.pythonhosted.org/packages/30/5b/05ec8f224dd31cc294a5e0483fd6385d8991ffe4c0312978f5924ac053a5/litellm-1.109.1-cp310-abi3-manylinux_2_28_x86_64.whl /build/litellm.whl
ADD --checksum=sha256:3f2aed527ba42128438945b947b706c21fc4f3aff8b45ab5274193d20618def6 \
    https://files.pythonhosted.org/packages/02/dc/4a48937477833d77d942d81a55b955878ba486f877bc0180d2e2f5db2d4c/litellm_proxy_extras-0.4.113-py3-none-any.whl /wheels/litellm_proxy_extras-0.4.113-py3-none-any.whl
COPY prepare-wheel.py /build/prepare-wheel.py
COPY baseline/ /build/baseline/
COPY patched/ /build/patched/
RUN python /build/prepare-wheel.py /build/litellm.whl \
    /wheels/litellm-1.109.1-cp310-abi3-manylinux_2_28_x86_64.whl /build/baseline /build/patched

FROM runtime-base AS builder
RUN apt-get -o Acquire::Retries=2 update && \
    apt-get install --yes --no-install-recommends g++-14=14.2.0-19 libc6-dev && \
    rm -rf /var/lib/apt/lists/*
ENV UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never UV_HTTP_TIMEOUT=120 \
    CC=/usr/bin/gcc-14 CXX=/usr/bin/g++-14 PATH="/app/.venv/bin:${PATH}"
COPY requirements.txt /build/requirements.txt
RUN --mount=type=cache,target=/root/.cache/uv \
    uv venv --python python3.13 /app/.venv && \
    uv pip install --python /app/.venv/bin/python --no-deps --require-hashes -r /build/requirements.txt

COPY --from=node /opt/node/node-v26.13.1-linux-x64/ /opt/node/
COPY schema.prisma /app/schema.prisma
RUN PATH="/opt/node/bin:${PATH}" HOME=/opt/prisma XDG_CACHE_HOME=/opt/prisma/.cache PRISMA_BINARY_CACHE_DIR=/opt/prisma/binaries \
    prisma generate --schema=/app/schema.prisma

COPY --from=wheels /wheels/ /wheels/
RUN uv pip install --python /app/.venv/bin/python --no-deps /wheels/*.whl
COPY extension/ /build/extension/
RUN --mount=type=cache,target=/root/.cache/uv \
    if [ -f /build/extension/pyproject.toml ]; then \
        uv pip install --python /app/.venv/bin/python --no-deps /build/extension; \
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
EXPOSE 4000/tcp
ENTRYPOINT ["litellm"]
CMD ["--port", "4000"]

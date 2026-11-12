# Uses the bundled BuildKit frontend; base images and dependency locks remain pinned.
ARG BASE_IMAGE=cgr.dev/chainguard/wolfi-base@sha256:1d95114038f76513a9ace6fca107d5582b08c65981f81f61cb56bf7fd2ef216d
ARG UV_IMAGE=ghcr.io/astral-sh/uv:0.11.7@sha256:240fb85ab0f263ef12f492d8476aa3a2e4e1e333f7d67fbdd923d00a506a516a
FROM ${UV_IMAGE} AS uvbin
FROM ${BASE_IMAGE} AS runtime-system
USER root
RUN printf '%s\n' 'https://packages.wolfi.dev/os' > /etc/apk/repositories && apk add --no-cache bash openssl tzdata nodejs python-3.13 libsndfile

FROM runtime-system AS builder
WORKDIR /app
COPY --from=uvbin /uv /usr/local/bin/uv
RUN apk add --no-cache gcc git python-3.13-dev openssl-dev npm
ENV UV_PROJECT_ENVIRONMENT=/app/.venv UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=0 PATH="/app/.venv/bin:/opt/rust/bin:${PATH}" LITELLM_LOCAL_MODEL_COST_MAP=True LITELLM_TELEMETRY=False
COPY daswork/install-rust.py daswork/rust-toolchain-artifacts.json daswork/
RUN python3.13 daswork/install-rust.py --manifest daswork/rust-toolchain-artifacts.json --prefix /opt/rust && rustc --version > daswork/rustc-version.txt && grep -q '^rustc 1\.98\.0 ' daswork/rustc-version.txt
COPY pyproject.toml uv.lock ./
COPY enterprise/pyproject.toml enterprise/
COPY litellm-proxy-extras/pyproject.toml litellm-proxy-extras/
RUN --mount=type=cache,id=daswork-native-runtime-uv,target=/root/.cache/uv uv sync --frozen --no-install-project --no-install-workspace --no-default-groups --no-editable --extra proxy --extra proxy-runtime --extra extra_proxy --extra semantic-router --extra saml --extra bedrock-realtime --group admin-mcp --python python3.13
COPY . .
RUN --mount=type=cache,id=daswork-native-runtime-uv,target=/root/.cache/uv --mount=type=cache,id=daswork-native-runtime-cargo,target=/root/.cargo --mount=type=cache,id=daswork-native-runtime-target,target=/app/litellm-rust/target uv cache clean litellm && uv sync --frozen --no-default-groups --no-editable --extra proxy --extra proxy-runtime --extra extra_proxy --extra semantic-router --extra saml --extra bedrock-realtime --group admin-mcp --python python3.13 --config-settings-package litellm:build-args=--locked
RUN XDG_CACHE_HOME=/opt/prisma/.cache PRISMA_BINARY_CACHE_DIR=/opt/prisma/binaries npm_config_cache=/root/.npm prisma generate --schema=/app/schema.prisma
RUN cp uv.lock daswork/uv.lock && uv pip check && python daswork/verify-runtime.py --check-inputs /app

FROM runtime-system AS runtime
USER root
ARG DASWORK_RUNTIME_PATCH=daswork-router-cost-replay-off-peak-dates-v1
ARG DASWORK_TAG_BUDGET_PATCH=none
LABEL org.daswork.profile="LITELLM_NATIVE_RUNTIME_V1" org.daswork.source-commit="246c0e126b6ef09654af058a9f0cb966ad78c18d" org.daswork.runtime-patch="${DASWORK_RUNTIME_PATCH}" org.daswork.tag-budget-patch="${DASWORK_TAG_BUDGET_PATCH}"
WORKDIR /app
ENV PATH="/app/.venv/bin:${PATH}" PRISMA_BINARY_CACHE_DIR=/opt/prisma/binaries PRISMA_CLI_PATH=/opt/prisma/binaries/node_modules/.bin/prisma PRISMA_CLI_QUERY_ENGINE_TYPE=binary PRISMA_OFFLINE_MODE=true LITELLM_LOCAL_MODEL_COST_MAP=True LITELLM_TELEMETRY=False
COPY --from=builder /app/.venv /app/.venv
COPY --from=builder /app/schema.prisma /app/schema.prisma
COPY --from=builder /app/enterprise /app/enterprise
COPY --from=builder /app/litellm-proxy-extras /app/litellm-proxy-extras
COPY --from=builder /app/litellm/proxy/prisma_migration.py /app/litellm/proxy/prisma_migration.py
COPY --from=builder /app/daswork /app/daswork
COPY --from=builder /opt/prisma /opt/prisma
RUN chmod -R a+rX /opt/prisma && python /app/daswork/verify-runtime.py --expected-tag-budget "$DASWORK_TAG_BUDGET_PATCH" --write /app/daswork/runtime-manifest.json
EXPOSE 4000/tcp
ENTRYPOINT ["/app/.venv/bin/litellm"]
CMD ["--port", "4000"]

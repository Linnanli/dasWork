# Development API contract fixture only; dependency metadata remains from the base image.
# This is not the release artifact or enterprise license acceptance.
FROM ghcr.io/berriai/litellm@sha256:3d88bd757134a00e8c00237b85a021ab1f6d54abb9c1df750f411dbe7256a500
ARG DASWORK_RUNTIME_PATCH=none
LABEL org.daswork.test-only="source-overlay" org.daswork.source-commit="246c0e126b6ef09654af058a9f0cb966ad78c18d" org.daswork.runtime-patch="$DASWORK_RUNTIME_PATCH"
COPY litellm /snapshot/litellm
COPY enterprise /snapshot/enterprise
COPY litellm-proxy-extras /snapshot/litellm-proxy-extras
COPY schema.prisma pyproject.toml /snapshot/
COPY start_proxy.py check-cost-replay.py pricing-schema.json runtime-patch-manifest.json /test-fixture/
ENV PYTHONPATH=/snapshot:/snapshot/enterprise:/snapshot/litellm-proxy-extras LITELLM_LOCAL_MODEL_COST_MAP=True LITELLM_TELEMETRY=False
WORKDIR /snapshot
RUN prisma generate --schema=/snapshot/schema.prisma
ENTRYPOINT ["python", "/test-fixture/start_proxy.py"]

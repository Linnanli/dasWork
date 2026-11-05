FROM node:22-bookworm-slim
WORKDIR /workspace
RUN npm install --global pnpm@10.34.5
COPY package.json pnpm-lock.yaml ./
ARG FAIL_AFTER_INSTALL=1
ARG OFFLINE_FLAG=
RUN --network=none --mount=type=cache,id=daswork-owned-pnpm-cache-probe-0c657dae,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store $OFFLINE_FLAG && \
    if [ "$FAIL_AFTER_INSTALL" = 1 ]; then echo CACHE_PROBE_EXPECTED_FAILURE_AFTER_INSTALL; exit 83; fi
RUN --network=none node -e "const assert = require('node:assert/strict'); const isNumber = require('is-number'); assert.equal(isNumber('42'), true); assert.equal(isNumber('abc'), false); console.log('CACHE_PROBE_PACKAGE_WORKS_AFTER_STORE_UNMOUNT')"

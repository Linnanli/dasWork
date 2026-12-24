ARG PYTHON_IMAGE=python:3.13-slim
FROM ${PYTHON_IMAGE}
WORKDIR /scanner
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/tmp
RUN python -m pip install --no-cache-dir \
    'fastapi==0.162.0' 'uvicorn==0.54.0' 'python-multipart==0.0.33' \
    'skillspector @ https://codeload.github.com/NVIDIA/skillspector/zip/62c2fe8622f580ac292d4078c3b71f790194dbbd#sha256=d21243fe23d41866b7b575ae42196f7c07a79ded58de63947f6d8548ef23f8ff' \
    && python -c "from skillspector.mcp_server import run_scan"
COPY litellm/litellm/proxy/discovery_endpoints/skill_scanner_adapter/server.py .
USER 65534:65534
ENTRYPOINT ["python","/scanner/server.py"]

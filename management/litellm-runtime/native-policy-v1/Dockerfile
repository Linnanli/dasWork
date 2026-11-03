ARG NATIVE_RUNTIME=daswork/litellm-native-runtime:246c0e12-cost-replay-v1
FROM ${NATIVE_RUNTIME}
LABEL org.daswork.native-policy="litellm-session-admission-v1" org.daswork.source-commit="246c0e126b6ef09654af058a9f0cb966ad78c18d"
LABEL org.daswork.native-process-control="v1"
RUN python /app/daswork/verify-runtime.py --expect /app/daswork/build-manifest.json
COPY daswork_native_policy /opt/daswork-policy/daswork_native_policy
ENV PYTHONPATH=/opt/daswork-policy
ENTRYPOINT ["/app/.venv/bin/python", "-m", "uvicorn", "daswork_native_policy.app:create_app", "--factory"]
CMD ["--host", "0.0.0.0", "--port", "4000", "--lifespan", "on"]

#!/bin/sh
set -eu

config=/tmp/daswork-squid.conf
cat > "$config" <<'EOF'
http_port 3128
pid_filename /tmp/daswork-squid.pid
cache deny all
access_log none
cache_log none
acl https_port port 443
EOF

# The deployment allowlist contains exact DNS names, with the same syntax as the Java input check.
awk '
    BEGIN {
        count = split(ENVIRON["ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS"], hosts, ",")
        for (i = 1; i <= count; i++) {
            host = tolower(hosts[i])
            gsub(/^[[:space:]]+|[[:space:]]+$/, "", host)
            if (host == "") continue
            if (host !~ /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/ ||
                host ~ /^[0-9.]+$/ || host ~ /\.(localhost|local)$/) exit 1
            gsub(/\./, "[.]", host)
            print "acl provider_host dstdom_regex -n -i ^" host "$"
            allowed = 1
        }
        if (allowed) print "http_access allow CONNECT https_port provider_host"
    }
' >> "$config"
printf '%s\n' 'http_access deny all' >> "$config"
exec squid -N -d1 -f "$config"

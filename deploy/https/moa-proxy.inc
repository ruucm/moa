# The upstream must be a production server bound ONLY to loopback.
proxy_pass http://127.0.0.1:16001;
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Forwarded-Host $host;
proxy_set_header X-Forwarded-Port 443;
proxy_set_header X-Forwarded-Proto https;
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Moa-Client-IP $remote_addr;
proxy_set_header Forwarded "";
proxy_set_header X-Middleware-Subrequest "";
proxy_set_header X-Original-URL "";
proxy_set_header X-Rewrite-URL "";
proxy_set_header Connection "";
proxy_read_timeout 3600s;
proxy_buffering off;

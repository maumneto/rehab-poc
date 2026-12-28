# Cofre de chaves (ADR 014). O selo "static" abre o cofre sozinho a cada início, com uma chave que
# fica em infra/generated. É aceitável só em desenvolvimento.
storage "raft" {
  path    = "/openbao/file"
  node_id = "openbao"
}

listener "tcp" {
  address         = "0.0.0.0:8200"
  tls_cert_file   = "/tls/servidor.crt"
  tls_key_file    = "/tls/servidor.key"
  tls_min_version = "tls13"
}

seal "static" {
  current_key_id = "desenvolvimento"
  current_key    = "file:///openbao/selo.key"
}

api_addr     = "https://openbao:8200"
cluster_addr = "https://openbao:8201"

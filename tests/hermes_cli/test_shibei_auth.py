"""中能拾贝登录代理：地址拼接和与平台一致的口令加密。"""

from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives import serialization

from hermes_cli.web_routers.shibei_auth import api_url, encrypt_secret


def test_api_url_keeps_the_api_prefix_once():
    base = "http://192.168.7.43:8084/api"
    assert api_url(base, "/getSysConfig") == "http://192.168.7.43:8084/api/getSysConfig"
    assert api_url(base, "/oauth/token") == "http://192.168.7.43:8084/api/oauth/token"
    assert api_url(base, "/api/oauth/token") == "http://192.168.7.43:8084/api/oauth/token"
    assert api_url(base, "http://example.test/oauth/token") == "http://example.test/oauth/token"
    assert api_url(base, "/user") == "http://192.168.7.43:8084/api/user"
    assert api_url(base, "/org/MicroAppService/queryList") == (
        "http://192.168.7.43:8084/api/org/MicroAppService/queryList"
    )


def test_rsa_secret_uses_the_platform_prefix():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    ).decode()
    sealed = encrypt_secret("rsa", "secret", {"rsaPublicKey": pem})
    assert sealed.startswith("rsa")
    assert sealed != "secret"

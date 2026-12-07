#!/usr/bin/env python3
"""Signs an APK with APK Signature Scheme v2 (what Android 7 and later check; this app needs Android 8+), using the
app's own key from its PKCS#12 keystore, then checks the result. Only the standard library and pyca/cryptography.

    sign_apk.py UNSIGNED.apk SIGNED.apk KEYSTORE.p12 PASSWORD_FILE

The key itself is never in the repository: it lives with the app's owner (see android/README.md).
Format: https://source.android.com/docs/security/features/apksigning/v2
"""
import hashlib
import struct
import sys

from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat, pkcs12

V2_ID = 0x7109871A
RSA_PKCS1_SHA256 = 0x0103
MAGIC = b"APK Sig Block 42"
CHUNK = 1 << 20


def u32(n): return struct.pack("<I", n)
def u64(n): return struct.pack("<Q", n)
def lp(b): return u32(len(b)) + b


def eocd_offset(data):
    for i in range(len(data) - 22, max(-1, len(data) - 22 - 65536), -1):
        if data[i:i + 4] == b"PK\x05\x06" and i + 22 + struct.unpack("<H", data[i + 20:i + 22])[0] == len(data):
            return i
    raise ValueError("not a zip/APK: no end of central directory")


def sections(data):
    e = eocd_offset(data)
    cd_size, cd_off = struct.unpack("<II", data[e + 12:e + 20])
    if cd_off + cd_size != e:
        raise ValueError("central directory is not right before its end record")
    return e, cd_off, cd_size


def content_digest(parts):
    chunks = []
    for part in parts:
        for o in range(0, len(part), CHUNK):
            c = part[o:o + CHUNK]
            chunks.append(hashlib.sha256(b"\xa5" + u32(len(c)) + c).digest())
    return hashlib.sha256(b"\x5a" + u32(len(chunks)) + b"".join(chunks)).digest()


def sign(unsigned, signed, keystore, password):
    data = open(unsigned, "rb").read()
    e, cd_off, _ = sections(data)
    if data[cd_off - 16:cd_off] == MAGIC:
        raise ValueError("this APK already has a signing block")
    key, cert, _ = pkcs12.load_key_and_certificates(open(keystore, "rb").read(), password.encode())
    if not isinstance(key, rsa.RSAPrivateKey) or key.key_size < 2048:
        raise ValueError("expected an RSA key of 2048 bits or more")
    entries, cd, eocd = data[:cd_off], data[cd_off:e], data[e:]
    digest = content_digest([entries, cd, eocd])          # the end record already points where the block will start

    cert_der = cert.public_bytes(Encoding.DER)
    spki = key.public_key().public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)
    signed_data = lp(lp(u32(RSA_PKCS1_SHA256) + lp(digest))) + lp(lp(cert_der)) + lp(b"")
    sig = key.sign(signed_data, padding.PKCS1v15(), hashes.SHA256())
    signer = lp(signed_data) + lp(lp(u32(RSA_PKCS1_SHA256) + lp(sig))) + lp(spki)
    v2 = lp(lp(signer))
    pairs = u64(4 + len(v2)) + u32(V2_ID) + v2
    size = len(pairs) + 8 + 16
    block = u64(size) + pairs + u64(size) + MAGIC

    new_eocd = eocd[:16] + u32(cd_off + len(block)) + eocd[20:]
    open(signed, "wb").write(entries + block + cd + new_eocd)
    return verify(signed)


def verify(path):
    """Checks a v2-signed APK the way Android does: block, digest, signature, key and certificate agree."""
    data = open(path, "rb").read()
    e, cd_off, _ = sections(data)
    if data[cd_off - 16:cd_off] != MAGIC:
        raise ValueError("no APK signing block")
    size = struct.unpack("<Q", data[cd_off - 24:cd_off - 16])[0]
    start = cd_off - size - 8
    if struct.unpack("<Q", data[start:start + 8])[0] != size:
        raise ValueError("signing block sizes disagree")
    pos, end, v2 = start + 8, cd_off - 24, None
    while pos < end:
        n = struct.unpack("<Q", data[pos:pos + 8])[0]
        pid = struct.unpack("<I", data[pos + 8:pos + 12])[0]
        if pid == V2_ID:
            v2 = data[pos + 12:pos + 8 + n]
        pos += 8 + n
    if v2 is None:
        raise ValueError("no v2 signature")

    def take(b, o):
        n = struct.unpack("<I", b[o:o + 4])[0]
        return b[o + 4:o + 4 + n], o + 4 + n

    signers, _ = take(v2, 0)
    signer, _ = take(signers, 0)
    signed_data, o = take(signer, 0)
    sigs, o = take(signer, o)
    spki, _ = take(signer, o)
    sig_rec, _ = take(sigs, 0)
    alg = struct.unpack("<I", sig_rec[:4])[0]
    sig, _ = take(sig_rec, 4)
    if alg != RSA_PKCS1_SHA256:
        raise ValueError(f"unexpected algorithm {alg:#x}")
    pub = x509.load_der_x509_certificate(take(take(signed_data, take(signed_data, 0)[1])[0], 0)[0]).public_key()
    from cryptography.hazmat.primitives.serialization import load_der_public_key
    key = load_der_public_key(spki)
    key.verify(sig, signed_data, padding.PKCS1v15(), hashes.SHA256())             # raises if wrong
    if pub.public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo) != spki:
        raise ValueError("certificate and public key disagree")
    digests, _ = take(signed_data, 0)
    rec, _ = take(digests, 0)
    want, _ = take(rec, 4)
    eocd = data[e:]
    eocd_as_signed = eocd[:16] + u32(start) + eocd[20:]
    got = content_digest([data[:start], data[cd_off:e], eocd_as_signed])
    if got != want:
        raise ValueError("content digest does not match")
    cert = x509.load_der_x509_certificate(take(take(signed_data, take(signed_data, 0)[1])[0], 0)[0])
    return {"sha256_cert": hashlib.sha256(cert.public_bytes(Encoding.DER)).hexdigest(), "subject": cert.subject.rfc4514_string(), "bytes": len(data)}


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--verify":
        print(verify(sys.argv[2]))
    elif len(sys.argv) == 5:
        pw = open(sys.argv[4]).read().strip()
        print(sign(sys.argv[1], sys.argv[2], sys.argv[3], pw))
    else:
        sys.exit(__doc__)

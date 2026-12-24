"""The folder of the user's Koofr where the books wait for the tablet. `bun run koofr` keeps the password and checks, with an invented file, that all works.

The password is one the user makes in Koofr for this program alone. It is typed here, goes only to Koofr, and is kept in the Credential Manager of Windows.
"""

import base64
import ctypes
import getpass
import hashlib
import http.client
import json
import os
import sys
import tempfile
import time
from ctypes import wintypes
from typing import Any, BinaryIO, Callable, Dict, List, Optional, Tuple
from urllib.parse import urlencode, urlsplit

API = "https://app.koofr.net"
FOLDER = "Leitor do Stacks"
PART = 1 << 23  # as much as the tablet asks at a time
WAIT = 10  # seconds, when it says that it was asked too much
NAME = "stacks-leitor-koofr"  # in the Credential Manager
READER = "https://gsteiners.github.io"  # where the page that will ask for the books is


class Problem(Exception):
    """The message is for the user."""


class Koofr:
    def __init__(self, user: str, password: str, api: str = API):
        self.api = urlsplit(api)
        if self.api.scheme != "https" and self.api.hostname != "127.0.0.1":  # the tests have a Koofr of their own
            raise ValueError("The password only goes by https.")
        self.auth = "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()
        mounts = self.json("GET", "/api/v2.1/mounts")["mounts"]
        self.mount = next((m for m in mounts if m.get("isPrimary")), None)
        if not self.mount:
            raise Problem("O Koofr não disse qual é a pasta principal da conta.")

    def ask(self, method: str, path: str, params: Optional[Dict[str, str]] = None, headers: Optional[Dict[str, str]] = None, body: Any = None, tries: int = 4) -> Tuple[http.client.HTTPConnection, http.client.HTTPResponse]:
        kind = http.client.HTTPSConnection if self.api.scheme == "https" else http.client.HTTPConnection
        line = kind(self.api.netloc, timeout=120)
        try:
            line.request(method, path + (f"?{urlencode(params)}" if params else ""), body=body, headers={"Authorization": self.auth, **(headers or {})})
            answer = line.getresponse()
        except OSError as e:
            line.close()
            raise Problem(f"Não consegui falar com o Koofr: {e}") from e
        if answer.status >= 400:
            said = answer.read(300).decode(errors="replace")
            line.close()
            if answer.status == 429 and tries > 1 and (body is None or isinstance(body, str)):  # too many questions at once; what was sent of a file cannot be sent again
                time.sleep(WAIT)
                return self.ask(method, path, params, headers, body, tries - 1)
            if answer.status == 401:
                raise Problem("O Koofr não aceitou o e-mail ou a senha de aplicativo.")
            raise Problem(f"O Koofr respondeu com um erro ({answer.status}) a {method} {path.rsplit('/', 1)[-1]}: {said}")
        return line, answer

    def json(self, method: str, path: str, params: Optional[Dict[str, str]] = None, body: Any = None) -> Any:
        line, answer = self.ask(method, path, params, {"Content-Type": "application/json"} if body is not None else None, json.dumps(body) if body is not None else None)
        said = answer.read()
        line.close()
        return json.loads(said) if said.strip() else None

    def _files(self, what: str) -> str:
        return f"/api/v2.1/mounts/{self.mount['id']}/files/{what}"

    def files(self) -> List[Dict[str, Any]]:
        """What is in the folder, which is made if it is not there."""
        if not any(f["name"] == FOLDER and f["type"] == "dir" for f in self.json("GET", self._files("list"), {"path": "/"})["files"]):
            self.json("POST", self._files("folder"), {"path": "/"}, {"name": FOLDER})
        return [f for f in self.json("GET", self._files("list"), {"path": f"/{FOLDER}"})["files"] if f["type"] == "file"]

    def send(self, name: str, file: BinaryIO, size: int, progress: Callable[[int], None] = lambda sent: None) -> Dict[str, Any]:
        """Puts a file in the folder, in place of the one with its name."""
        edge = f"----{os.urandom(16).hex()}"
        head = f'--{edge}\r\nContent-Disposition: form-data; name="file"; filename="file"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode()
        tail = f"\r\n--{edge}--\r\n".encode()

        def body():
            yield head
            sent = 0
            while part := file.read(1 << 20):
                yield part
                sent += len(part)
                progress(sent)
            yield tail

        headers = {"Content-Type": f"multipart/form-data; boundary={edge}", "Content-Length": str(len(head) + size + len(tail))}
        line, answer = self.ask("POST", "/content" + self._files("put"), {"path": f"/{FOLDER}", "filename": name, "info": "true", "overwrite": "true", "autorename": "false"}, headers, body())
        said = json.loads(answer.read())
        line.close()
        return said

    def part(self, name: str, start: int, end: int) -> Tuple[bytes, http.client.HTTPResponse]:
        """The bytes from `start` to `end`, without the last, asked as the page in the tablet will."""
        line, answer = self.ask("GET", "/content" + self._files("get"), {"path": f"/{FOLDER}/{name}"}, {"Range": f"bytes={start}-{end - 1}", "Origin": READER})
        said = answer.read()
        line.close()
        return said, answer

    def remove(self, name: str) -> None:
        self.json("DELETE", self._files("remove"), {"path": f"/{FOLDER}/{name}"})


# --------------------------------------------------------------------------- the password


class _Credential(ctypes.Structure):
    _fields_ = [
        ("Flags", wintypes.DWORD), ("Type", wintypes.DWORD), ("TargetName", wintypes.LPWSTR), ("Comment", wintypes.LPWSTR), ("LastWritten", wintypes.FILETIME),
        ("CredentialBlobSize", wintypes.DWORD), ("CredentialBlob", ctypes.c_void_p), ("Persist", wintypes.DWORD), ("AttributeCount", wintypes.DWORD),
        ("Attributes", ctypes.c_void_p), ("TargetAlias", wintypes.LPWSTR), ("UserName", wintypes.LPWSTR),
    ]


def _windows() -> Any:
    lib = ctypes.WinDLL("advapi32", use_last_error=True)
    lib.CredReadW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.POINTER(ctypes.POINTER(_Credential))]
    lib.CredWriteW.argtypes = [ctypes.POINTER(_Credential), wintypes.DWORD]
    lib.CredDeleteW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD]
    lib.CredFree.argtypes = [ctypes.c_void_p]
    return lib


def kept(name: str = NAME) -> Optional[Tuple[str, str]]:
    """The user and the password, if they were typed before."""
    lib, found = _windows(), ctypes.POINTER(_Credential)()
    if not lib.CredReadW(name, 1, 0, ctypes.byref(found)):
        return None
    try:
        c = found.contents
        return c.UserName, ctypes.string_at(c.CredentialBlob, c.CredentialBlobSize).decode("utf-16-le")
    finally:
        lib.CredFree(found)


def opened() -> Optional[Koofr]:
    """The user's Koofr, or None if they never gave the password. A copy of the programs that is only being tried says in COTEJO_KOOFR_URL where its own is, in this computer."""
    if url := os.environ.get("COTEJO_KOOFR_URL"):
        return Koofr("teste", "teste", url)
    known = kept()
    return Koofr(*known) if known else None


def keep(user: str, password: str, name: str = NAME) -> None:
    said = password.encode("utf-16-le")
    blob = ctypes.create_string_buffer(said, len(said))
    c = _Credential(Type=1, TargetName=name, CredentialBlobSize=len(said), CredentialBlob=ctypes.cast(blob, ctypes.c_void_p), Persist=2, UserName=user)  # generic, of this computer
    if not _windows().CredWriteW(ctypes.byref(c), 0):
        raise Problem(f"O Windows não guardou a senha (erro {ctypes.get_last_error()}).")


def forget(name: str = NAME) -> bool:
    return bool(_windows().CredDeleteW(name, 1, 0))


# --------------------------------------------------------------------------- the check


def check(koofr: Koofr, size: int, say: Callable[[str], None] = print) -> None:
    """Sends invented files, reads them as the tablet will, and takes them away. They are named as the real ones: Koofr refuses to give some files by their name, as any `.bin`."""
    koofr.files()
    _there_and_back(koofr, "teste do leitor (pode apagar).stacks", b"\x1f\x8b", min(size, 3 << 20), say)
    _there_and_back(koofr, "teste do leitor (pode apagar).pdf", b"%PDF-1.4\n", size, say)


def _there_and_back(koofr: Koofr, name: str, start: bytes, size: int, say: Callable[[str], None]) -> None:
    with tempfile.TemporaryFile() as file:
        whole = hashlib.md5()
        for at in range(0, size, PART):
            part = os.urandom(min(PART, size - at))
            if not at:
                part = start + part[len(start):]
            whole.update(part)
            file.write(part)
        file.seek(0)
        say(f"Enviando um {name.rsplit('.', 1)[1]} de {size / 2**20:.0f} MB…")
        try:
            began, told = time.time(), [0]

            def progress(sent: int) -> None:
                if size > 10 << 20 and sent * 10 // size > told[0]:
                    told[0] = sent * 10 // size
                    say(f"  {told[0] * 10}%")

            koofr.send(name, file, size, progress)
            say(f"Enviado em {time.time() - began:.0f} s.")
            there = next((f for f in koofr.files() if f["name"] == name), None)
            if not there or there["size"] != size:
                raise Problem(f"O arquivo chegou diferente: {there}")
            say(f"O Koofr {'confirma' if there.get('hash') == whole.hexdigest() else 'não informa'} o MD5 do arquivo.")
            say("Baixando em partes, como o tablet fará…")
            began, back, ways = time.time(), hashlib.md5(), set()
            for at in range(0, size, PART):
                part, answer = koofr.part(name, at, min(at + PART, size))
                ways.add((answer.status, answer.getheader("Access-Control-Allow-Origin")))
                if len(part) != min(PART, size - at):
                    raise Problem(f"Pedi uma parte e vieram {len(part)} bytes (resposta {answer.status}). O Koofr não baixa em partes.")
                back.update(part)
            if back.digest() != whole.digest():
                raise Problem("O que voltou não é igual ao que foi.")
            if any(origin not in (READER, "*") for _, origin in ways):
                raise Problem(f"O Koofr não deixa a página do leitor ler o arquivo: {ways}")
            say(f"Baixado em {time.time() - began:.0f} s, igual ao que foi ({', '.join(str(s) for s, _ in sorted(ways, key=str))}).")
        finally:
            if any(f["name"] == name for f in koofr.files()):
                koofr.remove(name)
                say("Arquivo de teste apagado. Ele pode ficar na lixeira do Koofr.")


def main(args: List[str]) -> int:
    if args == ["esquecer"]:
        print("Senha apagada deste computador." if forget() else "Não havia senha guardada.")
        return 0
    if args and not (len(args) == 1 and args[0].isdigit() and int(args[0]) > 0):
        print("Use `bun run koofr`, `bun run koofr 50` (para testar com 50 MB) ou `bun run koofr esquecer`.")
        return 1
    try:
        known = kept()
        if not known:
            print("Crie uma senha de aplicativo em https://app.koofr.net/app/admin/preferences/password (App passwords). Não use a senha da sua conta.")
            known = input("E-mail do Koofr: ").strip(), getpass.getpass("Senha de aplicativo (não aparece ao digitar ou colar): ").strip()
        koofr = Koofr(*known)
        if not kept():
            keep(*known)
            print("A senha foi aceita, e guardada no Gerenciador de Credenciais do Windows.")
        if koofr.mount.get("spaceTotal"):
            print(f"Espaço: {koofr.mount.get('spaceUsed', 0) / 1024:.1f} de {koofr.mount['spaceTotal'] / 1024:.1f} GB usados.")
        check(koofr, (int(args[0]) if args else 360) << 20)  # the largest book the user has there is of 358 MB
    except (Problem, OSError, http.client.HTTPException) as e:
        print(e if isinstance(e, Problem) else f"A conexão com o Koofr caiu: {e!r}")
        return 1
    print("Tudo certo.")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main(sys.argv[1:]))

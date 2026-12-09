import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import tarfile


ROOT = Path(__file__).resolve().parents[1]
PRIVATE_KEY = re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----")
TOKEN = re.compile(rb"(?:npm_[A-Za-z0-9]{36,}|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})")


def source_path(root, name):
    if not isinstance(name, str) or not name or "\\" in name or ":" in name:
        raise ValueError(f"Invalid package path: {name!r}")
    parts = PurePosixPath(name).parts
    if PurePosixPath(name).is_absolute() or "/".join(parts) != name or any(p in (".", "..") for p in parts):
        raise ValueError(f"Unsafe package path: {name!r}")
    lower = [p.lower() for p in parts]
    if any(p in {"node_modules", ".git", ".ssh", ".aws", ".azure", ".gnupg"} for p in lower):
        raise ValueError(f"Forbidden package path: {name}")
    if name == "lib/client.js" or name.startswith(("src/legacy/", "src/dsh/", "tmp/")) or name == "AGENTS.md" or any(p == ".env" or p.startswith(".env.") or p in {"credentials", "credentials.json", "id_rsa", "id_ed25519", ".netrc", ".pypirc"} or p.endswith((".pem", ".key", ".p12", ".pfx")) for p in lower):
        raise ValueError(f"Sensitive or legacy package path: {name}")
    path = root
    for part in parts:
        path = path / part
        if path.is_symlink() or path.is_junction():
            raise ValueError(f"Linked package path: {name}")
    if not path.resolve(strict=True).is_relative_to(root) or not path.is_file():
        raise ValueError(f"Package path is not an internal regular file: {name}")
    return path


def read_source(root, name):
    data = source_path(root, name).read_bytes()
    if PRIVATE_KEY.search(data) or TOKEN.search(data):
        raise ValueError(f"Credential material in package file: {name}")
    if PurePosixPath(name).name == ".npmrc":
        for line in data.decode("utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith(("#", ";")) and re.search(r"(?:_auth|password|username|token|https?://[^/\s]+@)", line, re.I):
                raise ValueError(f"Credential setting in package file: {name}")
    return data


def pack(root, manifest_path, output):
    root = root.resolve(strict=True)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
    if not isinstance(manifest, list) or len(manifest) != 1:
        raise ValueError("Expected one npm pack --dry-run --ignore-scripts --json result")
    package = json.loads(read_source(root, "package.json"))
    record = manifest[0]
    if (record["name"], record["version"]) != (package["name"], package["version"]):
        raise ValueError("npm packing manifest does not match package name/version")
    base = [entry["path"] for entry in record["files"]]
    if len(set(base)) != len(base):
        raise ValueError("Duplicate npm package paths")
    names = set(base)
    if "package.json" not in names:
        raise ValueError("npm packing manifest omits package.json")
    snapshot_base = "reference/upstream-v0.13.13/"
    snapshot_path = snapshot_base + "SNAPSHOT.json"
    provenance_path = "lib/client-source.provenance.json"
    snapshot = json.loads(read_source(root, snapshot_path))
    provenance = json.loads(read_source(root, provenance_path))
    names.update((snapshot_path, provenance_path, "scripts/pack-release.py"))
    required = [(snapshot_base + entry["path"], entry) for entry in snapshot["files"]]
    required += [(entry["path"], entry) for entry in provenance["sources"]]
    required += [(entry["path"], entry) for entry in provenance.get("artifacts", [])]
    required += [(entry["path"], entry) for entry in provenance.get("styles", [])]
    required.append((provenance["output"], provenance))
    names.update(name for name, _ in required)
    contents = {name: read_source(root, name) for name in sorted(names)}
    for name, entry in required:
        data = contents[name]
        if hashlib.sha256(data).hexdigest() != entry["sha256"] or ("bytes" in entry and len(data) != entry["bytes"]):
            raise ValueError(f"Source record does not match: {name}")
    output = output.absolute()
    if not output.parent.is_dir() or output.exists() and (output.is_symlink() or output.is_junction()):
        raise ValueError("Output parent must exist and output must not be a link")
    if output.resolve() in [source_path(root, name) for name in names]:
        raise ValueError("Output would overwrite a package source")
    with output.open("wb") as raw:
        with gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0, compresslevel=9) as compressed:
            with tarfile.open(fileobj=compressed, mode="w", format=tarfile.PAX_FORMAT) as archive:
                for name, data in contents.items():
                    info = tarfile.TarInfo("package/" + name)
                    info.size = len(data)
                    info.mode = 0o644
                    info.mtime = info.uid = info.gid = 0
                    info.uname = info.gname = ""
                    archive.addfile(info, io.BytesIO(data))
    result = {"path": str(output), "files": len(names), "addedToNpmManifest": sorted(names - set(base)), "bytes": output.stat().st_size, "sha256": hashlib.file_digest(output.open("rb"), "sha256").hexdigest()}
    with tarfile.open(output, "r:gz") as archive:
        members = archive.getmembers()
        assert [entry.name for entry in members] == ["package/" + name for name in contents]
        assert all(entry.isfile() and entry.uid == entry.gid == entry.mtime == 0 and entry.mode == 0o644 for entry in members)
        for entry, data in zip(members, contents.values()):
            assert archive.extractfile(entry).read() == data
    return result


def main():
    parser = argparse.ArgumentParser(description="Build a deterministic release tarball from saved npm pack --dry-run --ignore-scripts --json output.")
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    print(json.dumps(pack(ROOT, args.manifest, args.output), indent=2))


if __name__ == "__main__":
    main()

import sys
import json
import struct
import os
import re
import base64
import subprocess
from datetime import datetime

# Personal settings (your CVs folder, git commit identity, resume filename)
# live in config.json next to this file, NOT in this script — that file is
# gitignored so cloning this repo never exposes anyone's real name, email, or
# folder layout. See config.example.json for the template; copy it to
# config.json and fill in your own values before first use.
CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")


def load_config():
    if not os.path.isfile(CONFIG_PATH):
        raise RuntimeError(
            f"Missing {CONFIG_PATH}. Copy config.example.json to config.json in the same "
            "folder and fill in your own values (see README.md)."
        )
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        config = json.load(f)
    required = ["cvsDir", "gitUserName", "gitUserEmail", "cvFilename"]
    missing = [k for k in required if not config.get(k)]
    if missing:
        raise RuntimeError(f"config.json is missing required field(s): {', '.join(missing)}")
    return config


INVALID_CHARS_RE = re.compile(r'[\\/:*?"<>|]')
WHITESPACE_RE = re.compile(r"\s+")
CREATE_NO_WINDOW = 0x08000000

# Loaded lazily inside main()'s try/except (not at import time) so a missing/
# broken config.json is reported back through the native-messaging protocol
# as a normal {"ok": false, "error": ...} reply instead of an uncaught
# traceback Chrome can't surface to the extension.
BASE_DIR = None
MASTER_DIR = None
GIT_USER_NAME = None
GIT_USER_EMAIL = None
CV_FILENAME = None


def apply_config():
    global BASE_DIR, MASTER_DIR, GIT_USER_NAME, GIT_USER_EMAIL, CV_FILENAME
    config = load_config()
    BASE_DIR = config["cvsDir"]
    MASTER_DIR = os.path.join(os.path.dirname(BASE_DIR), "master-resume")
    GIT_USER_NAME = config["gitUserName"]
    GIT_USER_EMAIL = config["gitUserEmail"]
    CV_FILENAME = config["cvFilename"]


def read_message():
    raw_length = sys.stdin.buffer.read(4)
    if len(raw_length) == 0:
        sys.exit(0)
    message_length = struct.unpack("=I", raw_length)[0]
    message = sys.stdin.buffer.read(message_length).decode("utf-8")
    return json.loads(message)


def send_message(message_dict):
    encoded = json.dumps(message_dict).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("=I", len(encoded)))
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.flush()


def sanitize(name):
    name = (name or "").strip()
    name = INVALID_CHARS_RE.sub(" ", name)
    name = WHITESPACE_RE.sub(" ", name).strip()
    return name or "Unknown"


def run_git(args, cwd):
    kwargs = {}
    if os.name == "nt":
        kwargs["creationflags"] = CREATE_NO_WINDOW
    return subprocess.run(["git"] + args, cwd=cwd, capture_output=True, text=True, **kwargs)


def ensure_git_repo(dir_path):
    os.makedirs(dir_path, exist_ok=True)
    if not os.path.isdir(os.path.join(dir_path, ".git")):
        result = run_git(["init"], dir_path)
        if result.returncode != 0:
            raise RuntimeError(f"git init failed: {result.stderr.strip()}")


def git_commit(dir_path, message):
    """Stages everything and commits if there's anything staged. Returns
    whether a commit was made (false when there were no changes)."""
    run_git(["add", "-A"], dir_path)
    diff = run_git(["diff", "--cached", "--quiet"], dir_path)
    if diff.returncode == 0:
        return False
    result = run_git(
        [
            "-c", f"user.name={GIT_USER_NAME}",
            "-c", f"user.email={GIT_USER_EMAIL}",
            "commit", "-m", message
        ],
        dir_path
    )
    if result.returncode != 0:
        raise RuntimeError(f"git commit failed: {result.stderr.strip()}")
    return True


def action_save_pdf(msg):
    pdf_b64 = msg.get("pdfBase64", "")
    company = sanitize(msg.get("company") or "Unknown Company")
    position = sanitize(msg.get("position") or "Unknown Position")
    now = datetime.now()
    date_str = now.strftime("%Y-%m-%d")

    ensure_git_repo(BASE_DIR)

    subfolder = f"{company}_{position}"
    target_dir = os.path.join(BASE_DIR, subfolder)
    os.makedirs(target_dir, exist_ok=True)
    target_path = os.path.join(target_dir, CV_FILENAME)

    pdf_bytes = base64.b64decode(pdf_b64)
    with open(target_path, "wb") as f:
        f.write(pdf_bytes)

    index_path = os.path.join(BASE_DIR, "index.json")
    entries = []
    if os.path.exists(index_path):
        try:
            with open(index_path, "r", encoding="utf-8") as f:
                entries = json.load(f)
        except Exception:
            entries = []
    entries.append({
        "date": date_str,
        "generatedAt": now.isoformat(timespec="seconds"),
        "company": msg.get("company") or "Unknown Company",
        "position": msg.get("position") or "Unknown Position",
        "file": f"{subfolder}/{CV_FILENAME}",
        "applicationId": msg.get("applicationId")
    })
    with open(index_path, "w", encoding="utf-8") as f:
        json.dump(entries, f, ensure_ascii=False, indent=2)

    git_commit(BASE_DIR, f"Update resume for {company} - {position} ({date_str})")

    return {"ok": True, "path": target_path}


def action_list_index(msg):
    """Reads back the flat index.json of every PDF ever saved, for the
    Application Tracker's CV-linkage matching. Never errors just because
    nothing has been saved yet - an empty/missing index is a normal state,
    not a failure."""
    index_path = os.path.join(BASE_DIR, "index.json")
    entries = []
    if os.path.exists(index_path):
        try:
            with open(index_path, "r", encoding="utf-8") as f:
                entries = json.load(f)
        except Exception:
            entries = []
    return {"ok": True, "entries": entries, "baseDir": BASE_DIR}


def action_save_master_resume(msg):
    text = msg.get("text", "")
    ensure_git_repo(MASTER_DIR)
    target_path = os.path.join(MASTER_DIR, "master-resume.txt")
    with open(target_path, "w", encoding="utf-8") as f:
        f.write(text)
    committed = git_commit(MASTER_DIR, f"Update master resume - {datetime.now().isoformat(timespec='seconds')}")
    return {"ok": True, "path": target_path, "committed": committed}


def main():
    try:
        apply_config()
        msg = read_message()
        action = msg.get("action", "save_pdf")
        if action == "save_master_resume":
            result = action_save_master_resume(msg)
        elif action == "list_index":
            result = action_list_index(msg)
        else:
            result = action_save_pdf(msg)
        send_message(result)
    except Exception as e:
        send_message({"ok": False, "error": str(e)})


if __name__ == "__main__":
    main()

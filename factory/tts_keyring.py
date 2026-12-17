"""Ubuntu Secret Service bridge. Invoked with system Python in isolated mode."""

import sys


def main():
    from keyring.backends.SecretService import Keyring
    from keyring.errors import PasswordDeleteError

    operation, account = sys.argv[1:]
    store = Keyring()
    service = "AI Content Factory · Gemini TTS"
    if operation == "set":
        store.set_password(service, account, sys.stdin.read())
    elif operation == "remove":
        try:
            store.delete_password(service, account)
        except PasswordDeleteError:
            if store.get_password(service, account):
                raise
    elif operation == "get":
        sys.stdout.write(store.get_password(service, account) or "")


if __name__ == "__main__":
    main()

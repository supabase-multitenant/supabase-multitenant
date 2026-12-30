#!/bin/sh
# This installer is retired: the project continues as MultiBasy.
cat >&2 <<'MESSAGE'
This project is now MultiBasy. Nothing was installed or changed.

On a Linux server with ports 80 and 443 reachable:

    git clone https://github.com/multibasy/multibasy.git
    sudo multibasy/install.sh

https://github.com/multibasy/multibasy
MESSAGE
exit 1

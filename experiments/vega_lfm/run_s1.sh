#!/bin/sh
# S1 spike. Usage: ./run_s1.sh [N_TEXTS]   (default 200; 1000 for the full alignment corpus)
cd "$(dirname "$0")"
N_TEXTS="${1:-200}" PYTORCH_ENABLE_MPS_FALLBACK=1 .venv/bin/python -u s1_attach_lfm.py 2>&1 | tee "s1-t${1:-200}.log"

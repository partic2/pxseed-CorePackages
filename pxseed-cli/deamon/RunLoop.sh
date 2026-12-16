#!/bin/sh

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
CMD_FILE="$SCRIPT_DIR/cmd.txt"
OUT_FILE="$SCRIPT_DIR/stdout.txt"
ERR_FILE="$SCRIPT_DIR/stderr.txt"

while true; do
    if [ ! -f "$CMD_FILE" ]; then
        echo "cmd.txt not found, exiting."
        break
    fi

    # 读取第一个非空行作为命令
    CMD=""
    while IFS= read -r line || [ -n "$line" ]; do
        if [ -n "$line" ]; then
            CMD="$line"
            break
        fi
    done < "$CMD_FILE"

    # cmd.txt 为空或全为空白行时直接退出
    if [ -z "$CMD" ]; then
        echo "cmd.txt is empty, exiting."
        break
    fi

    echo "Running: $CMD"
    eval "$CMD" > "$OUT_FILE" 2> "$ERR_FILE"

    if [ ! -f "$CMD_FILE" ]; then
        echo "cmd.txt removed, exiting."
        break
    fi
done

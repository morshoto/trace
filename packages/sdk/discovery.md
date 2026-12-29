Supply a dedicated synthetic root. Use codex/ or claude/ subtrees with
.jsonl files, or codex- and claude-prefixed .jsonl files. Unknown names
outside provider folders are ignored. Traversal is depth first in code
unit order, once per device and inode. Do not modify the tree during
discovery. Links are rejected. This local fixture reader does not provide
a sandbox against concurrent directory replacement or hostile mounts.

# Slate compatibility

The Slate integration remains untouched. Its window registry continues to load `/apps/career-engine/` and the existing Career Doc iframe route. This repository mirrors those relative paths in its own host.

`CAREER_ENGINE_MODE=slate` is deliberately non-destructive: it reports that a configured adapter is required rather than guessing an API target or writing into Slate data stores.

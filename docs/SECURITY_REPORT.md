# Security report

The extraction excludes secret files, user career data, local databases, runtime logs and machine-specific configuration. `npm run scan:secrets` rejects tracked `.env` files, upstream Firebase config and common token patterns. It is a guardrail, not a substitute for human secret review.

The upstream Firebase config was replaced by an empty configuration file so Firebase/OAuth cannot be activated from committed credentials.

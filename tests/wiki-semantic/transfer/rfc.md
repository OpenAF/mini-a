When sending a PING packet, a peer MUST include the nonce as the correlation-key.

A peer SHOULD NOT stop processing on a channel before validating the signature.

When sending a QUERY packet, a peer MAY include the token as the correlation-key.

An envelope consists of a prefix followed by an optional body.

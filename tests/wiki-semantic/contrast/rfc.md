A broker that has more than one active delivery MUST maintain a list of active deliveries in the order received.

A peer that has more than one pending signal MUST keep a queue of pending signals in the order sent.

The responder SHOULD provide the same attributes in response to a PEEK operation as it would have provided if the operation had been FETCH. However, a responder MAY omit attributes that require extra work.

A node that has more than one pending job MAY keep a list of pending jobs in the order received.

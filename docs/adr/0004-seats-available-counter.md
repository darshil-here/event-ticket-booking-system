# SeatsAvailable as a database-guarded counter

Each **Event** will store both its **Capacity** and a mutable `seats_available` counter, changed only inside the same transaction that creates or cancels a **Booking** (or adds seats), and guarded by a database check constraint that `seats_available` stays between 0 and `capacity`. Deriving availability as capacity minus confirmed tickets was rejected because the API contract is expressed directly in terms of a seat count that must fail cleanly without changing on invalid bookings, and a guarded counter makes that atomic conditional decrement a single indexed update. The consequence is an invariant every seat-changing path must uphold transactionally — `seats_available = capacity − confirmed tickets` — which concurrency tests must verify, since a path that bypasses the transaction can drift the counter.

## Considered Options

- **Derived availability**: cannot drift, but obscures the counter the API and admin add-seats operation are expressed in, and complicates atomic decrements.

// Domain tables arrive in later tickets (Users, then Events, then Bookings).
// This intentionally empty schema lets Drizzle Kit produce the initial
// migration, proving migrations apply cleanly to an empty database.
export {};

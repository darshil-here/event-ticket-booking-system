# Event Ticket Booking

The domain language for an MVP where **Users** book seats at **Events** managed by **Admins**.

## Language

**User**:
A registered account holder who can make **Bookings** for **Events**.
_Avoid_: Customer, attendee, account

**Admin**:
A **User** who manages **Events** and their **Capacity**.
_Avoid_: Superuser, organizer

**Event**:
A scheduled occurrence at a venue that **Users** can book seats for, identified by an **EventCode** and classified by **Category**. An **Event** has a start time, a **TicketPrice**, and a **Capacity**.
_Avoid_: Session, listing

**EventCode**:
The unique, human-facing identifier assigned to an **Event**.
_Avoid_: Slug, SKU

**Category**:
The kind of an **Event**: concert, conference, sports, theatre, or other.
_Avoid_: Type, genre

**Capacity**:
The total number of seats ever made available for an **Event**.
_Avoid_: SeatsAvailable, seat count

**SeatsAvailable**:
The number of seats for an **Event** that are part of its **Capacity** but are not held by a confirmed **Booking**.
_Avoid_: Remaining seats, availability

**Booking**:
A **User**'s reservation of a number of seats for one **Event**, with a status of confirmed or cancelled and a total price fixed when the **Booking** is made.
_Avoid_: Order, purchase

**TicketPrice**:
The amount charged for one seat at an **Event**, denominated in Indian rupees.
_Avoid_: Fare, rate

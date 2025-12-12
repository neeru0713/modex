/**
 * server.js
 * Single-file Express + Mongoose app for a ticket/appointment booking system.
 *
 * Key ideas:
 * - Shows/trips stored as a single document; bookings are embedded subdocuments.
 * - Booking creation uses a single atomic findOneAndUpdate that:
 *     - checks availableSeats >= requested seats
 *     - decrements availableSeats
 *     - pushes a booking subdoc with status=PENDING
 *   -> This avoids multi-document transactions and prevents overbooking under concurrency.
 * - Background sweeper:
 *     - Confirms (simulated) some PENDING bookings after a short simulated "payment" delay.
 *     - Periodically expires PENDING bookings older than 2 minutes and restores seats.
 *
 * Run: node server.js
 */

const express = require("express");
const mongoose = require("mongoose");
const bodyParser = require("body-parser");
const { v4: uuidv4 } = require("uuid");

const app = express();
app.use(bodyParser.json());

const MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/ticket_system";

// ----- Schemas -----
const bookingSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true }, // use uuid so we can reference easily
    user: { type: String, required: true },
    seats: { type: Number, required: true },
    status: { type: String, enum: ["PENDING", "CONFIRMED", "FAILED"], default: "PENDING" },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const showSchema = new mongoose.Schema({
  name: { type: String, required: true },
  startTime: { type: Date, required: true },
  totalSeats: { type: Number, required: true },
  availableSeats: { type: Number, required: true },
  bookings: { type: [bookingSchema], default: [] },
});

const Show = mongoose.model("Show", showSchema);

// ----- Connect to DB -----
mongoose
  .connect(MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => {
    console.log("MongoDB connected:", MONGODB_URI);
  })
  .catch((err) => {
    console.error("MongoDB connection error:", err);
    process.exit(1);
  });

// ----- API -----

// Health
app.get("/health", (req, res) => res.json({ status: "ok" }));

// Admin: create a show/trip/slot
app.post("/admin/shows", async (req, res) => {
  try {
    const { name, startTime, totalSeats } = req.body;
    if (!name || !startTime || !totalSeats) return res.status(400).json({ error: "name,startTime,totalSeats required" });
    const show = new Show({
      name,
      startTime: new Date(startTime),
      totalSeats,
      availableSeats: totalSeats,
    });
    await show.save();
    res.json({ show });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "server error" });
  }
});

// Public: list shows with availability
app.get("/shows", async (req, res) => {
  try {
    const shows = await Show.find({}, { bookings: 0 }).lean(); // hide bookings by default
    res.json({ shows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "server error" });
  }
});

// Public: get show details including bookings (for demo/admin)
app.get("/shows/:id", async (req, res) => {
  try {
    const show = await Show.findById(req.params.id).lean();
    if (!show) return res.status(404).json({ error: "show not found" });
    res.json({ show });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "server error" });
  }
});

/**
 * Booking endpoint
 * Body: { user: string, seats: number }
 *
 * Core atomic operation:
 * findOneAndUpdate filter: { _id: showId, availableSeats: { $gte: seats } }
 * update: { $inc: { availableSeats: -seats }, $push: { bookings: bookingDoc } }
 *
 * If result is null -> insufficient seats (FAILED).
 * If result returned -> booking created with PENDING status.
 *
 * We simulate external processing (like payment) by scheduling a confirmation after a short time.
 */
app.post("/shows/:id/book", async (req, res) => {
  try {
    const showId = req.params.id;
    const { user, seats } = req.body;
    if (!user || !seats || seats <= 0) return res.status(400).json({ error: "user and positive seats required" });

    const bookingId = uuidv4();
    const bookingDoc = { _id: bookingId, user, seats, status: "PENDING", createdAt: new Date() };

    // Atomic attempt to create booking and decrement seats
    const updated = await Show.findOneAndUpdate(
      { _id: showId, availableSeats: { $gte: seats } },
      { $inc: { availableSeats: -seats }, $push: { bookings: bookingDoc } },
      { new: true }
    );

    if (!updated) {
      // no seats available or show not found
      return res.status(409).json({ booking: { id: bookingId, status: "FAILED", reason: "insufficient seats or show not found" } });
    }

    // Booking created with PENDING. Simulate async confirmation (payment) after a short delay.
    // In production this would be webhook/callback from payment gateway.
    setTimeout(async () => {
      try {
        // only confirm if still PENDING
        const conf = await Show.findOneAndUpdate(
          { _id: showId, "bookings._id": bookingId, "bookings.status": "PENDING" },
          { $set: { "bookings.$.status": "CONFIRMED" } },
          { new: true }
        );
        if (conf) {
          console.log("Booking confirmed:", bookingId);
        }
      } catch (e) {
        console.error("Error confirming booking", e);
      }
    }, 5000); // 5 seconds simulate processing

    res.json({ booking: { id: bookingId, status: "PENDING", showId, seats, user } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "server error" });
  }
});

// List bookings for a show
app.get("/shows/:id/bookings", async (req, res) => {
  try {
    const show = await Show.findById(req.params.id, { bookings: 1, name: 1 }).lean();
    if (!show) return res.status(404).json({ error: "show not found" });
    res.json({ showId: show._id, name: show.name, bookings: show.bookings });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "server error" });
  }
});

// Get booking status by id (scan shows) - for demo only
app.get("/booking/:bookingId", async (req, res) => {
  try {
    const bookingId = req.params.bookingId;
    // query for a show containing the booking
    const show = await Show.findOne({ "bookings._id": bookingId }, { "bookings.$": 1, name: 1 }).lean();
    if (!show) return res.status(404).json({ error: "booking not found" });
    const booking = show.bookings[0];
    res.json({ showId: show._id, showName: show.name, booking });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "server error" });
  }
});

// ----- Background job: expire old PENDING bookings (> 2 minutes) -----
const PENDING_EXPIRY_MS = 2 * 60 * 1000; // 2 minutes

async function sweepExpirePendingBookings() {
  try {
    const cutoff = new Date(Date.now() - PENDING_EXPIRY_MS);
    // Find shows that have at least one PENDING booking older than cutoff
    const shows = await Show.find({ "bookings": { $elemMatch: { status: "PENDING", createdAt: { $lt: cutoff } } } }).lean();

    for (const show of shows) {
      // iterate over pending bookings to expire
      const pendingOld = (show.bookings || []).filter((b) => b.status === "PENDING" && b.createdAt < cutoff);
      for (const b of pendingOld) {
        // Atomically mark this booking FAILED and restore seats by incrementing availableSeats by b.seats
        const update = await Show.findOneAndUpdate(
          { _id: show._id, "bookings._id": b._id, "bookings.status": "PENDING" },
          { $set: { "bookings.$.status": "FAILED" }, $inc: { availableSeats: b.seats } },
          { new: true }
        );

        if (update) {
          console.log(`Expired booking ${b._id} on show ${show._id}. Restored ${b.seats} seats.`);
        }
      }
    }
  } catch (err) {
    console.error("Error sweeping pending bookings:", err);
  }
}

// run every 30 seconds
setInterval(sweepExpirePendingBookings, 30 * 1000);

// ----- Server start -----
const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
  console.log(`Endpoints: GET /shows, POST /admin/shows, POST /shows/:id/book, GET /shows/:id/bookings, GET /booking/:bookingId`);
});

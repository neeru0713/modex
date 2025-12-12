import React, { useEffect, useState } from "react";

const API_BASE = "http://localhost:4000";

function App() {
  const [shows, setShows] = useState([]);
  const [selectedShow, setSelectedShow] = useState("");
  const [user, setUser] = useState("guest");
  const [seats, setSeats] = useState(1);
  const [message, setMessage] = useState("");
  const [bookingId, setBookingId] = useState("");
  const [bookings, setBookings] = useState([]);

  // Fetch all shows
  async function loadShows() {
    const res = await fetch(`${API_BASE}/shows`);
    const data = await res.json();
    setShows(data.shows || []);
  }
  useEffect(() => { loadShows(); }, []);

  // Create a dummy show
  async function createShow() {
    await fetch(`${API_BASE}/admin/shows`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Demo Show " + Math.floor(Math.random() * 1000),
        startTime: new Date(Date.now() + 3600000).toISOString(),
        totalSeats: 40,
      }),
    });
    loadShows();
  }

  // Book seats
  async function book() {
    if (!selectedShow) return alert("Please select a show");
    const res = await fetch(`${API_BASE}/shows/${selectedShow}/book`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user, seats: Number(seats) }),
    });

    const data = await res.json();
    if (res.ok) {
      setMessage("Booking Created (PENDING): " + data.booking.id);
      setBookingId(data.booking.id);
      setTimeout(checkBookingStatus, 3000);
    } else {
      setMessage("Booking Failed");
    }
  }

  // Fetch booking status
  async function checkBookingStatus() {
    if (!bookingId) return;
    const res = await fetch(`${API_BASE}/booking/${bookingId}`);
    const data = await res.json();
    if (res.ok) setMessage("Booking Status: " + data.booking.status);
  }

  // Fetch bookings for show
  async function loadBookings() {
    if (!selectedShow) return;
    const res = await fetch(`${API_BASE}/shows/${selectedShow}/bookings`);
    const data = await res.json();
    setBookings(data.bookings || []);
  }

  useEffect(() => { loadBookings(); }, [selectedShow]);

  return (
    <div style={{ padding: 20, fontFamily: "Arial" }}>
      <h2>Ticket Booking System</h2>

      {/* Admin: Create show */}
      <button onClick={createShow}>Create Demo Show (Admin)</button>
      <button onClick={loadShows} style={{ marginLeft: 10 }}>
        Refresh Shows
      </button>

      <h3 style={{ marginTop: 20 }}>Available Shows</h3>
      {shows.length === 0 && <p>No shows yet.</p>}

      <ul>
        {shows.map((s) => (
          <li key={s._id} style={{ marginBottom: 10 }}>
            <strong>{s.name}</strong> — Seats: {s.availableSeats}/{s.totalSeats}
            <button
              onClick={() => {
                setSelectedShow(s._id);
                setMessage("");
                setBookings([]);
                loadBookings();
              }}
              style={{
                marginLeft: 10,
                background: "#007bff",
                color: "white",
                padding: "4px 10px",
                border: "none",
                borderRadius: 5,
              }}
            >
              Select
            </button>
          </li>
        ))}
      </ul>

      <h3>Selected Show: {selectedShow || "None"}</h3>

      {/* Booking form */}
      <div style={{ marginTop: 10 }}>
        <input
          value={user}
          onChange={(e) => setUser(e.target.value)}
          placeholder="Enter username"
          style={{ padding: 6, marginRight: 8 }}
        />

        <input
          type="number"
          value={seats}
          onChange={(e) => setSeats(e.target.value)}
          style={{ padding: 6, width: 80 }}
        />

        <button
          onClick={book}
          style={{
            marginLeft: 8,
            background: "#28a745",
            color: "white",
            padding: "6px 12px",
            border: "none",
            borderRadius: 5,
          }}
        >
          Book
        </button>
      </div>

      <p style={{ marginTop: 10, fontWeight: "bold" }}>{message}</p>

      <h3>Bookings</h3>
      <button onClick={loadBookings}>Refresh Bookings</button>
      <ul>
        {bookings.map((b) => (
          <li key={b._id}>
            {b.user} — {b.seats} seats — <strong>{b.status}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default App;

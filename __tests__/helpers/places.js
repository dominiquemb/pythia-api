// Fixed places for tests, so chart calculations don't depend on Google's geocoder.
const PLACES = {
  "London, UK": { name: "London, UK", lat: 51.5074, lng: -0.1278, timeZoneId: "Europe/London" },
  "Paris, France": { name: "Paris, France", lat: 48.8566, lng: 2.3522, timeZoneId: "Europe/Paris" },
  "Los Angeles, CA": { name: "Los Angeles, CA, USA", lat: 34.0522, lng: -118.2437, timeZoneId: "America/Los_Angeles" },
};
module.exports = { PLACES };

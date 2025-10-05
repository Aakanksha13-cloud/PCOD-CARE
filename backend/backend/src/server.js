// backend/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const dotenv = require('dotenv');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Database connection
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'pcodcare',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'password'
});

// Middleware
app.use(helmet());
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Authentication middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access denied. No token provided.' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
    req.user = decoded;
    next();
  } catch (error) {
    res.status(403).json({ error: 'Invalid token.' });
  }
};

// =====================
// AUTH ROUTES
// =====================

// Register
app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, password, firstName, lastName, dateOfBirth } = req.body;

    // Check if user exists
    const existingUser = await pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email]
    );

    if (existingUser.rows.length > 0) {
      return res.status(400).json({ error: 'User already exists' });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // Create user
    const result = await pool.query(
      `INSERT INTO users (email, password_hash, first_name, last_name, date_of_birth)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING user_id, email, first_name, last_name`,
      [email, passwordHash, firstName, lastName, dateOfBirth]
    );

    const user = result.rows[0];

    // Generate token
    const token = jwt.sign(
      { userId: user.user_id, email: user.email },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '7d' }
    );

    res.status(201).json({
      token,
      user: {
        id: user.user_id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name
      }
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Server error during registration' });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    // Find user
    const result = await pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({ error: 'Invalid credentials' });
    }

    const user = result.rows[0];

    // Verify password
    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
      return res.status(400).json({ error: 'Invalid credentials' });
    }

    // Generate token
    const token = jwt.sign(
      { userId: user.user_id, email: user.email },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: {
        id: user.user_id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Server error during login' });
  }
});

// =====================
// USER ROUTES
// =====================

app.get('/api/user/profile', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT user_id, email, first_name, last_name, date_of_birth FROM users WHERE user_id = $1',
      [req.user.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = result.rows[0];
    res.json({
      id: user.user_id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      dateOfBirth: user.date_of_birth
    });
  } catch (error) {
    console.error('Profile fetch error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// =====================
// CYCLE TRACKER ROUTES
// =====================

app.get('/api/cycle/logs/:userId', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM cycle_logs 
       WHERE user_id = $1 
       ORDER BY period_start_date DESC`,
      [req.params.userId]
    );

    const logs = result.rows.map(row => ({
      id: row.log_id,
      userId: row.user_id,
      periodStartDate: row.period_start_date,
      periodEndDate: row.period_end_date,
      cycleLength: row.cycle_length,
      flowIntensity: row.flow_intensity,
      symptoms: row.symptoms,
      notes: row.notes,
      createdAt: row.created_at
    }));

    res.json(logs);
  } catch (error) {
    console.error('Cycle logs fetch error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/cycle/log', authenticateToken, async (req, res) => {
  try {
    const { userId, periodStartDate, periodEndDate, flowIntensity, symptoms, notes } = req.body;

    // Get previous cycle to calculate length
    const previousCycle = await pool.query(
      `SELECT period_start_date FROM cycle_logs 
       WHERE user_id = $1 
       ORDER BY period_start_date DESC 
       LIMIT 1`,
      [userId]
    );

    let cycleLength = null;
    if (previousCycle.rows.length > 0) {
      const prevDate = new Date(previousCycle.rows[0].period_start_date);
      const currentDate = new Date(periodStartDate);
      cycleLength = Math.floor((currentDate - prevDate) / (1000 * 60 * 60 * 24));
    }

    const result = await pool.query(
      `INSERT INTO cycle_logs (user_id, period_start_date, period_end_date, cycle_length, flow_intensity, symptoms, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [userId, periodStartDate, periodEndDate, cycleLength, flowIntensity, symptoms, notes]
    );

    const log = result.rows[0];
    res.status(201).json({
      id: log.log_id,
      userId: log.user_id,
      periodStartDate: log.period_start_date,
      periodEndDate: log.period_end_date,
      cycleLength: log.cycle_length,
      flowIntensity: log.flow_intensity,
      symptoms: log.symptoms,
      notes: log.notes,
      createdAt: log.created_at
    });
  } catch (error) {
    console.error('Cycle log creation error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// =====================
// MOOD TRACKER ROUTES
// =====================

app.get('/api/mood/logs/:userId', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM mood_logs 
       WHERE user_id = $1 
       ORDER BY logged_at DESC 
       LIMIT 30`,
      [req.params.userId]
    );

    const logs = result.rows.map(row => ({
      id: row.mood_id,
      userId: row.user_id,
      mood: row.mood,
      note: row.note,
      loggedAt: row.logged_at,
      cycleDay: row.cycle_day
    }));

    res.json(logs);
  } catch (error) {
    console.error('Mood logs fetch error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/mood/log', authenticateToken, async (req, res) => {
  try {
    const { userId, mood, note } = req.body;

    const result = await pool.query(
      `INSERT INTO mood_logs (user_id, mood, note)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [userId, mood, note]
    );

    const log = result.rows[0];
    res.status(201).json({
      id: log.mood_id,
      userId: log.user_id,
      mood: log.mood,
      note: log.note,
      loggedAt: log.logged_at
    });
  } catch (error) {
    console.error('Mood log creation error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// =====================
// NUTRITION ROUTES
// =====================

app.get('/api/nutrition/logs/:userId', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM meal_logs 
       WHERE user_id = $1 
       ORDER BY logged_at DESC 
       LIMIT 50`,
      [req.params.userId]
    );

    const logs = result.rows.map(row => ({
      id: row.meal_id,
      userId: row.user_id,
      mealType: row.meal_type,
      description: row.description,
      foods: row.foods,
      loggedAt: row.logged_at,
      analysisGenerated: row.analysis_generated
    }));

    res.json(logs);
  } catch (error) {
    console.error('Meal logs fetch error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/nutrition/log', authenticateToken, async (req, res) => {
  try {
    const { userId, mealType, description } = req.body;

    // Analyze food (simple logic - in production, use AI/ML)
    const analysis = analyzeMeal(description);

    const result = await pool.query(
      `INSERT INTO meal_logs (user_id, meal_type, description, analysis_generated)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [userId, mealType, description, JSON.stringify(analysis)]
    );

    const log = result.rows[0];
    res.status(201).json({
      meal: {
        id: log.meal_id,
        userId: log.user_id,
        mealType: log.meal_type,
        description: log.description,
        loggedAt: log.logged_at,
        analysisGenerated: analysis
      },
      analysis
    });
  } catch (error) {
    console.error('Meal log creation error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Simple meal analysis function
function analyzeMeal(description) {
  const lowerDesc = description.toLowerCase();
  const positives = [];
  const suggestions = [];
  let score = 5;

  // Check for positive ingredients
  if (lowerDesc.includes('chicken') || lowerDesc.includes('fish') || lowerDesc.includes('tofu')) {
    positives.push('Excellent lean protein source that helps stabilize blood sugar!');
    score += 2;
  }
  if (lowerDesc.includes('brown rice') || lowerDesc.includes('quinoa') || lowerDesc.includes('oats')) {
    positives.push('Great choice of complex carbohydrates with low glycemic index!');
    score += 2;
  }
  if (lowerDesc.includes('vegetables') || lowerDesc.includes('broccoli') || lowerDesc.includes('spinach') || lowerDesc.includes('salad')) {
    positives.push('Excellent fiber and nutrient content from vegetables!');
    score += 1;
  }

  // Check for things to improve
  if (lowerDesc.includes('white rice') || lowerDesc.includes('white bread')) {
    suggestions.push('Consider swapping white rice/bread for brown rice, quinoa, or whole grain alternatives for better blood sugar management.');
    score -= 1;
  }
  if (lowerDesc.includes('sugar') || lowerDesc.includes('sweet') || lowerDesc.includes('dessert')) {
    suggestions.push('Try to limit added sugars. If craving something sweet, opt for fresh fruit or Greek yogurt with berries.');
    score -= 2;
  }
  if (!lowerDesc.includes('vegetable') && !lowerDesc.includes('salad') && !lowerDesc.includes('greens')) {
    suggestions.push('Adding a side of vegetables would boost fiber and anti-inflammatory nutrients.');
  }

  // Ensure score is within bounds
  score = Math.max(1, Math.min(10, score));

  return {
    positives: positives.length > 0 ? positives : ['Thank you for logging this meal!'],
    suggestions: suggestions.length > 0 ? suggestions : ['This looks like a balanced meal!'],
    pcosFriendlinessScore: score
  };
}

// =====================
// PLACES API ROUTES (Google Places integration)
// =====================

app.get('/api/places/restaurants', authenticateToken, async (req, res) => {
  try {
    const { lat, lng } = req.query;
    
    // Mock data - in production, integrate with Google Places API
    const mockRestaurants = [
      {
        name: "Green Bowl Cafe",
        specialty: "Healthy Bowls & Smoothies",
        rating: 4.5,
        reviewCount: 127,
        distance: "0.5 miles",
        priceLevel: "$",
        address: "123 Wellness St",
        lat: parseFloat(lat) + 0.005,
        lng: parseFloat(lng) + 0.005,
        pcodFriendlyTags: ["Low-GI Options", "Build-Your-Own Bowls", "Sugar-Free Beverages"],
        phone: "+1234567890",
        website: "https://example.com"
      },
      {
        name: "Fresh & Fit Kitchen",
        specialty: "Organic & Whole Foods",
        rating: 4.7,
        reviewCount: 243,
        distance: "1.2 miles",
        priceLevel: "$$",
        address: "456 Health Ave",
        lat: parseFloat(lat) + 0.01,
        lng: parseFloat(lng) - 0.005,
        pcodFriendlyTags: ["Customizable Meals", "Gluten-Free", "High-Protein Options"],
        phone: "+1234567891"
      },
      {
        name: "Nourish Bistro",
        specialty: "Plant-Based & Mediterranean",
        rating: 4.6,
        reviewCount: 189,
        distance: "0.8 miles",
        priceLevel: "$",
        address: "789 Nutrition Blvd",
        lat: parseFloat(lat) - 0.005,
        lng: parseFloat(lng) + 0.01,
        pcodFriendlyTags: ["Anti-Inflammatory Menu", "Low-Carb Options", "Fresh Ingredients"],
        phone: "+1234567892"
      }
    ];

    res.json({ results: mockRestaurants });
  } catch (error) {
    console.error('Restaurant search error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/places/clinics', authenticateToken, async (req, res) => {
  try {
    const { lat, lng } = req.query;
    
    // Mock data - in production, integrate with Google Places API
    const mockClinics = [
      {
        name: "Dr. Sarah Johnson, MD",
        specialty: "Gynecologist & PCOS Specialist",
        rating: 4.8,
        reviewCount: 156,
        distance: "0.3 miles",
        address: "321 Medical Center Dr, Suite 100",
        lat: parseFloat(lat) + 0.003,
        lng: parseFloat(lng) + 0.003,
        patientsSay: "Very knowledgeable about PCOS, takes time to listen",
        phone: "+1234567893",
        website: "https://example-clinic.com"
      },
      {
        name: "Women's Health Clinic",
        specialty: "Endocrinology & Reproductive Health",
        rating: 4.6,
        reviewCount: 89,
        distance: "1.5 miles",
        address: "555 Healthcare Plaza",
        lat: parseFloat(lat) + 0.012,
        lng: parseFloat(lng) - 0.008,
        patientsSay: "Comprehensive PCOS care, supportive staff",
        phone: "+1234567894"
      },
      {
        name: "Dr. Michael Chen, Endocrinologist",
        specialty: "Hormone & Metabolic Disorders",
        rating: 4.9,
        reviewCount: 203,
        distance: "2.1 miles",
        address: "888 Wellness Way, 3rd Floor",
        lat: parseFloat(lat) - 0.015,
        lng: parseFloat(lng) + 0.012,
        patientsSay: "Expert in PCOS management, evidence-based approach",
        phone: "+1234567895",
        website: "https://example-endo.com"
      }
    ];

    res.json({ results: mockClinics });
  } catch (error) {
    console.error('Clinic search error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/geocode', authenticateToken, async (req, res) => {
  try {
    const { address } = req.query;
    
    // Mock geocoding - in production, use Google Geocoding API
    // For demo, return a default location
    res.json({
      location: {
        lat: 30.7333,
        lng: 76.7794 // Chandigarh coordinates
      }
    });
  } catch (error) {
    console.error('Geocoding error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// =====================
// HEALTH CHECK
// =====================

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'PCOD-CARE API is running' });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong!' });
});

// Start server
app.listen(PORT, () => {
  console.log(`PCOD-CARE server running on port ${PORT}`);
});

module.exports = app;
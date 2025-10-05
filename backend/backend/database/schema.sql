-- backend/database/schema.sql
-- PCOD-CARE Database Schema

-- Drop existing tables if they exist
DROP TABLE IF EXISTS meal_logs CASCADE;
DROP TABLE IF EXISTS mood_logs CASCADE;
DROP TABLE IF EXISTS cycle_logs CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- Create users table
CREATE TABLE users (
    user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    date_of_birth DATE,
    profile_picture VARCHAR(500),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    -- User preferences
    cycle_reference_type VARCHAR(20) DEFAULT 'clinical', -- 'clinical' or 'personal'
    personal_cycle_length INTEGER DEFAULT 28,
    notifications_enabled BOOLEAN DEFAULT true
);

-- Create cycle_logs table
CREATE TABLE cycle_logs (
    log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    period_start_date DATE NOT NULL,
    period_end_date DATE,
    cycle_length INTEGER, -- Calculated from previous cycle
    flow_intensity VARCHAR(20), -- 'light', 'medium', 'heavy'
    symptoms TEXT[], -- Array of symptoms
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_user FOREIGN KEY (user_id) REFERENCES users(user_id)
);

-- Create mood_logs table
CREATE TABLE mood_logs (
    mood_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    mood INTEGER NOT NULL CHECK (mood >= 1 AND mood <= 5), -- 1=Anxious, 5=Joyful
    note TEXT,
    logged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    cycle_day INTEGER, -- Day of cycle when logged (calculated)
    
    CONSTRAINT fk_user FOREIGN KEY (user_id) REFERENCES users(user_id)
);

-- Create meal_logs table
CREATE TABLE meal_logs (
    meal_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    meal_type VARCHAR(20) NOT NULL, -- 'breakfast', 'lunch', 'dinner', 'snack'
    description TEXT NOT NULL,
    foods TEXT[], -- Array of individual foods
    logged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    analysis_generated JSONB, -- Stores the AI analysis result
    
    CONSTRAINT fk_user FOREIGN KEY (user_id) REFERENCES users(user_id)
);

-- Create indexes for better query performance
CREATE INDEX idx_cycle_logs_user_date ON cycle_logs(user_id, period_start_date DESC);
CREATE INDEX idx_mood_logs_user_date ON mood_logs(user_id, logged_at DESC);
CREATE INDEX idx_meal_logs_user_date ON meal_logs(user_id, logged_at DESC);

-- Create function to automatically update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger for users table
CREATE TRIGGER update_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Insert sample data for testing (optional)
-- Uncomment below for development/testing

/*
-- Sample user
INSERT INTO users (email, password_hash, first_name, last_name, date_of_birth)
VALUES ('demo@pcodcare.com', '$2a$10$abcdefghijklmnopqrstuvwxyz', 'Demo', 'User', '1995-05-15');

-- Sample cycle logs
INSERT INTO cycle_logs (user_id, period_start_date, cycle_length, flow_intensity)
SELECT user_id, CURRENT_DATE - INTERVAL '35 days', 32, 'medium'
FROM users WHERE email = 'demo@pcodcare.com';

INSERT INTO cycle_logs (user_id, period_start_date, cycle_length, flow_intensity)
SELECT user_id, CURRENT_DATE - INTERVAL '3 days', 32, 'medium'
FROM users WHERE email = 'demo@pcodcare.com';

-- Sample mood logs
INSERT INTO mood_logs (user_id, mood, note)
SELECT user_id, 4, 'Feeling calm today'
FROM users WHERE email = 'demo@pcodcare.com';

-- Sample meal logs
INSERT INTO meal_logs (user_id, meal_type, description, analysis_generated)
SELECT user_id, 'breakfast', 'Greek yogurt with berries and almonds',
'{"positives": ["Excellent protein and antioxidants!"], "suggestions": [], "pcosFriendlinessScore": 9}'::jsonb
FROM users WHERE email = 'demo@pcodcare.com';
*/

-- Comments for documentation
COMMENT ON TABLE users IS 'Stores user account information and preferences';
COMMENT ON TABLE cycle_logs IS 'Tracks menstrual cycle data';
COMMENT ON TABLE mood_logs IS 'Tracks daily mood check-ins';
COMMENT ON TABLE meal_logs IS 'Tracks meals with PCOD-friendly analysis';

COMMENT ON COLUMN users.cycle_reference_type IS 'Whether to use clinical standard (21-35 days) or personal baseline';
COMMENT ON COLUMN cycle_logs.cycle_length IS 'Length in days, calculated from previous period start date';
COMMENT ON COLUMN mood_logs.mood IS 'Mood scale: 1=Anxious, 2=Low, 3=Neutral, 4=Calm, 5=Joyful';
COMMENT ON COLUMN meal_logs.analysis_generated IS 'JSON object containing positives, suggestions, and PCOD-friendliness score';
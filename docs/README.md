# Vymera™

A secure, fast, and modern communication platform for private messaging, voice/video communication, community interaction, and enterprise-grade features.

## Tech Stack

### Mobile Apps (Android & iOS)
- **React Native** - Cross-platform mobile framework
- **React Navigation** - Navigation
- **Socket.io Client** - Real-time communication
- **Redux Toolkit** - State management
- **AsyncStorage** - Local storage
- **Expo** - Development and build platform

### Backend
- **Node.js** - Runtime
- **Express** - Web framework
- **Socket.io** - Real-time communication
- **MySQL2** - Database with connection pooling
- **Twilio** - SMS OTP verification
- **AWS S3** - Media storage
- **AWS KMS** - Key management for encryption
- **AWS MediaConvert** - Video transcoding
- **WebRTC** - Voice/Video calling
- **Firebase** - Push notifications
- **Redis** - Rate limiting and caching
- **OpenSearch** - Full-text search
- **Prometheus/Grafana** - Monitoring and metrics

### Admin Panel
- **React** - Frontend framework
- **TailwindCSS** - Styling
- **Chart.js** - Analytics

## Project Structure

```
vymera/
├── backend/              # Node.js backend server
│   ├── controllers/      # API controllers
│   ├── services/         # Business logic services
│   ├── middleware/       # Express middleware
│   ├── routes/           # API routes
│   ├── db/               # Database connection and migrations
│   └── .github/workflows/# CI/CD pipelines
├── mobile/              # React Native mobile app
├── admin/               # React admin dashboard
└── shared/              # Shared types and utilities
```

## Features

### Core Communication
✓ Mobile OTP Verification
✓ Secure User Identity System
✓ Private Messaging with E2EE
✓ Voice Messaging
✓ Image/Video/File Sharing
✓ Voice Calls
✓ Video Calls
✓ Group Chat
✓ Message Search
✓ Message Receipts, Reactions, Mentions

### Enterprise Features
✓ Role-Based Access Control (RBAC)
✓ Session Management
✓ Comprehensive Audit Logging
✓ Rate Limiting with Redis
✓ GDPR Compliance (Right to Delete, Right to Export)
✓ Data Retention Policies
✓ Consent Management

### Security
✓ End-to-End Encryption (Signal Protocol-like)
✓ AWS KMS Integration
✓ Secure Key Storage
✓ Key Rotation Support

### Channels & Community
✓ Channel System
✓ Channel Posts
✓ Channel Subscriptions
✓ Public/Private Channels
✓ Channel Categories

### Business & API Platform
✓ Business Profiles
✓ Product Catalogs
✓ API Key Management
✓ API Usage Tracking
✓ Webhooks Support

### White-Label Support
✓ Multi-Tenant Architecture
✓ Tenant Configurations
✓ Custom Branding
✓ Tenant Isolation

### DevOps & Monitoring
✓ CI/CD Pipeline with GitHub Actions
✓ Docker Support
✓ Prometheus Metrics
✓ Grafana Dashboards
✓ Automated Testing
✓ Security Scanning

### Media Processing
✓ Image Compression
✓ Video Transcoding
✓ Thumbnail Generation
✓ Multiple Format Support

### Admin Features
✓ Complete Admin Dashboard
✓ User Management
✓ Analytics & Reports
✓ System Monitoring
✓ Configuration Management

## Getting Started

### Prerequisites
- Node.js 18+ or 20+
- MySQL 8.0+
- Redis 6.0+
- AWS Account (for S3, KMS, MediaConvert)
- OpenSearch instance (optional, for search)

### Backend
```bash
cd backend
npm install
cp .env.example .env
# Configure .env with your credentials
node db/init.js  # Initialize database
npm start
```

### Mobile
```bash
cd mobile
npm install
npm start
```

### Admin
```bash
cd admin
npm install
npm run dev
```

Default admin login: `admin` — the password is set via the `ADMIN_DEFAULT_PASSWORD` env var when the database is initialized, or a random one-time password is generated and printed to the console.

## Environment Variables

See `.env.example` files in each directory for required environment variables.

### Key Environment Variables
- `MYSQL_HOST`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` - Database configuration
- `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` - Redis configuration
- `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION` - AWS configuration
- `AWS_S3_BUCKET` - S3 bucket for media storage
- `KMS_KEY_ID` - AWS KMS key for encryption
- `MEDIACONVERT_ENDPOINT`, `MEDIACONVERT_ROLE_ARN` - AWS MediaConvert configuration
- `OPENSEARCH_URL`, `OPENSEARCH_USERNAME`, `OPENSEARCH_PASSWORD` - OpenSearch configuration
- `JWT_SECRET` - JWT signing secret
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` - Twilio configuration

## Deployment

### CI/CD Pipeline
The project includes a GitHub Actions workflow for automated CI/CD:
- Automated testing on push/PR
- Security scanning with Snyk
- Docker image building
- Automated deployment to staging/production

### Manual Deployment
```bash
# Pull latest changes
git pull origin main

# Install dependencies
cd backend
npm ci --production

# Run database migrations
node db/init.js

# Restart application
pm2 restart vymera-api
```

## Legal Information

### Terms of Service
Vymera is provided as-is for communication purposes. Users are responsible for their content and must comply with applicable laws.

### Privacy Policy
We collect minimal user data necessary for service delivery. All personal data is encrypted and stored securely. Users have the right to request data export or deletion under GDPR.

### Refund Policy
- **Subscription Refunds**: Refunds are available within 7 days of purchase for unused services
- **Automatic Renewals**: Users can cancel automatic renewals at any time
- **Service Discontinuation**: If the service is discontinued, prorated refunds will be provided
- **Refund Process**: Contact support@vymera.app with your account details

Vymera is powered by [Alphabetin Consulting & It Services Private Limited](https://alphabet-in.com).

## Support

For support, contact: support@vymera.app

## License

Copyright © 2024 Vymera. All rights reserved.

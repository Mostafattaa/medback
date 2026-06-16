# MedBridge — Graduation Project Documentation
## Frontend & Backend Tools and Libraries

This document lists all libraries, tools, and frameworks used in the **MedBridge** web application (both frontend and backend) and explains the role of each dependency.

---

## 💻 Frontend Technology Stack

The frontend is built using **React**, styled with **Tailwind CSS**, and bundled with **Vite** for high performance.

### Core Framework & Build Tools
* **React (v18.3.1)**: The core JavaScript library for building component-based, interactive user interfaces.
* **React DOM (v18.3.1)**: Serves as the entry point to the DOM, allowing React to render the component tree to the browser.
* **Vite (v5.2.8)**: Next-generation, extremely fast build tool and development server using ES modules.
* **Vite Plugin PWA (v1.2.0)**: Automatically generates service workers and web manifests to support Progressive Web App (PWA) features (offline mode, installable app).

### Styling & UI Components
* **Tailwind CSS (v3.4.3)**: A utility-first CSS framework used for styling components directly in markup, ensuring rapid development and a fully customized design system.
* **@material-tailwind/react (v2.1.10)**: A comprehensive UI component library built on top of Tailwind CSS, providing pre-styled, interactive elements (buttons, modals, dropdowns).
* **React Icons (v5.0.1)**: Provides popular icon packs (like Remix Icons, FontAwesome, Heroicons) compiled as lightweight React components.
* **PostCSS / Autoprefixer**: CSS build tools that compile Tailwind stylesheets and automatically add browser vendor prefixes (e.g., `-webkit-`, `-moz-`) for maximum compatibility.

### State Management & Data Fetching
* **@tanstack/react-query (v5.28.0)**: Handles caching, synchronizing, and updating server state. It minimizes duplicate API requests and automatically syncs client states with the backend database.
* **Zustand (v4.5.2)**: A lightweight, simple, and reactive state management library used for global client-side state (such as tracking user authentication status and stores).
* **Axios (v1.6.8)**: Promise-based HTTP client used to send requests from the browser to the backend REST API.

### Maps & Visualizations
* **Leaflet (v1.9.4) & React Leaflet (v4.2.1)**: Open-source interactive mapping libraries. Used to show nearby hospitals, blood requests, and map coordinate picker locations on interactive maps.
* **Recharts (v2.12.3)**: A charting library built with React and D3, used to display interactive dashboards, donation trends, and hospital inventory analytics graphs.

### Forms & Notifications
* **React Hook Form (v7.51.2)**: High-performance form validation library that simplifies input binding, validation rules, and error handling with minimal re-renders.
* **React Hot Toast (v2.4.1)**: A lightweight and customizable notification library to show success, warning, or error toast alerts.

### Client-Side Push Notifications
* **Firebase (v10.11.0)**: Client-side Firebase SDK utilized to register browsers for receiving real-time push notifications.

---

## ⚙️ Backend Technology Stack

The backend is a robust REST API built with **Node.js** and **Express.js**, storing data in **MongoDB** and utilizing **Redis** and **RabbitMQ** for caching and task queue queues.

### Web Server & Routing
* **Express.js (v5.2.1)**: Fast, minimalist, and unopinionated web framework for Node.js, used to create routes, handle requests, and run middleware.
* **CORS (v2.8.6)**: Middleware to allow cross-origin resource sharing, letting the frontend application query backend endpoints from a different domain.
* **Dotenv (v17.2.3)**: Loads configuration options and secrets from a `.env` file into `process.env`.

### Database & Caching
* **Mongoose (v9.0.2)**: MongoDB object modeling (ODM) library that provides validation, schema structure, and model interaction for MongoDB queries.
* **IoRedis (v5.10.1)**: High-performance Redis client for Node.js, used to manage cached data, speed up queries, and enforce API rate limits.

### Background Processing & Workers
* **Amqplib (v1.0.3)**: RabbitMQ client for Node.js. Used to send tasks to background workers asynchronously (like sending emails, push alerts, or processing appointments) via message queues.
* **Node-cron (v3.0.3)**: Task scheduler used to run periodic cron jobs in Node environment (like checking daily reminders and eligibility unlocks at midnight).

### Authentication & Security
* **JSON Web Token (jsonwebtoken v9.0.3)**: Used for secure, token-based authentication (session tokens, email verification, and reschedule tokens).
* **Bcryptjs (v3.0.3)**: Password hashing library to securely encrypt user passwords before storing them in MongoDB.
* **Crypto-js (v4.2.0)**: Used to encrypt sensitive database values, such as encrypting phone numbers to protect donor privacy.
* **Helmet (v8.1.0)**: Sets secure HTTP headers to protect the server from common attacks (XSS, Clickjacking, MIME sniffing).
* **Express Rate Limit (v8.3.1)**: Middleware to limit repeated requests to API endpoints to prevent DDoS and brute-force authentication attacks.
* **Express Mongo Sanitize (v2.2.0) & Mongo Sanitize (v1.1.0)**: Middleware that strips out restricted characters to prevent MongoDB operator injection attacks.
* **XSS Clean (v0.1.4)**: Middleware that sanitizes user input in request bodies, query strings, and parameters to block Cross-Site Scripting (XSS) attacks.

### Third-Party Services
* **Nodemailer (v8.0.3)**: Utility used to build and send custom HTML emails (like appointment reminders and hospital updates).
* **Firebase Admin (v13.7.0)**: Firebase Admin SDK, used on the server to dispatch push notifications to mobile/web devices via Firebase Cloud Messaging (FCM).
* **Cloudinary (v1.41.3) & Multer Storage Cloudinary (v4.0.0)**: Used for handling file uploads. **Multer** intercepts multi-part form data uploads (medical reports) and pipes them directly to **Cloudinary** for cloud storage.

### Monitoring & API Documentation
* **Sentry Node & Profiling (v10.49.0)**: Error tracking and performance monitoring SDK that logs application errors and profiles slow queries in real-time.
* **Swagger JSDoc (v6.2.8) & Swagger UI Express (v5.0.1)**: Reads JSDoc comments in source files to automatically build OpenAPI swagger documents, exposing a web interface to inspect and test API endpoints.
* **Winston (v3.19.0) & Morgan (v1.10.1)**: High-performance logging libraries. Winston manages application file logs, while Morgan logs HTTP request traffic.

### Development & Testing
* **Jest (v30.3.0)**: Testing framework used to run backend unit and integration test suites.
* **Nodemon (v3.1.14)**: Utility that monitors backend files and automatically restarts the Node.js application during development.

# Service Provider & Consumer API Documentation
## Testing the API

## Messaging & Conversations

### Create Conversation
- Method: POST
- URL: `/api/conversation`
- Purpose: Create a new conversation between a service provider and a consumer.

Request Body:
```json
{
  "serviceProviderId": 2,
  "consumerId": 5
}
```

Success Response (201):
```json
{
  "success": true,
  "conversation": {
    "id": 123,
    "serviceProviderId": 2,
    "consumerId": 5,
    "status": "ACTIVE",
    "createdAt": "2025-08-28T10:00:00.000Z"
  }
}
```

---

### Send Message (Simple)
- Method: POST
- URL: `/api/message`
- Purpose: Send a message to an existing conversation using conversation id, content, and sender type.

Request Body:
```json
{
  "id": 123,
  "content": "Hello, how can I help you?",
  "senderType": "service_provider"
}
```

Notes:
- `id` is the conversation id.
- `senderType` must be either "service_provider" or "consumer".
- The senderId is automatically determined based on the conversation and senderType.
- Response excludes internal fields: `messageType`, `metadata`, `updatedAt`.

**Service Provider Example:**
```json
{
  "id": 123,
  "content": "I can help you with your plumbing issue. When would be a good time?",
  "senderType": "service_provider"
}
```

**Consumer Example:**
```json
{
  "id": 123,
  "content": "I need help with a leaky faucet",
  "senderType": "consumer"
}
```

Success Response (201):
```json
{
  "success": true,
  "message": {
    "id": 456,
    "conversationId": 123,
    "senderId": 2,
    "senderType": "service_provider",
    "content": "I can help you with your plumbing issue. When would be a good time?",
    "isRead": false,
    "createdAt": "2025-08-28T10:05:00.000Z"
  }
}
```

---

## Service Provider Messaging Options

Service providers have access to multiple messaging APIs for different purposes:

### 1. Simple Message API
Use the simple API above with `"senderType": "service_provider"` for basic text messages.

### 2. Full Message API
For more control, use the full messaging API:

**Send General Message:**
```json
POST /api/message/send
{
  "conversationId": 123,
  "senderId": 2,
  "senderType": "service_provider",
  "messageType": "GENERAL",
  "content": "Hello, I can help you with your issue."
}
```

**Send Offer:**
```json
POST /api/message/offer
{
  "conversationId": 123,
  "senderId": 2,
  "senderType": "service_provider",
  "amount": 150,
  "description": "Plumbing repair for leaky faucet",
  "validityHours": 24
}
```

**Send Charge:**
```json
POST /api/message/charge
{
  "conversationId": 123,
  "senderId": 2,
  "senderType": "service_provider",
  "amount": 200,
  "description": "Service call and parts replacement",
  "breakdown": ["Labor: $100", "Parts: $80", "Travel: $20"]
}
```

### 3. Message Types Available
- `GENERAL`: Regular text messages
- `OFFER`: Service offers with pricing
- `CHARGE`: Service charges and billing
- `PAYMENT`: Payment confirmations
- `ACCEPT`: Accepting offers
- `DECLINE`: Declining offers

---

### Get Messages by Conversation Id (Simple)
- Method: GET
- URL: `/api/messages?id={conversationId}`
- Purpose: Fetch all messages for a given conversation id (ascending by time).

Example:
```
GET /api/messages?id=123
```

Success Response (200):
```json
{
  "success": true,
  "messages": [
    {
      "id": 1,
      "conversationId": 123,
      "senderId": 5,
      "senderType": "consumer",
      "content": "Hi",
      "isRead": false,
      "createdAt": "2025-08-28T10:00:00.000Z"
    }
  ]
}
```

Error Responses:
- 400: `{ "error": "id (conversation ID) query param is required" }`
- 404: `{ "error": "Conversation not found" }`

---

### Update Conversation Status
- Method: PUT
- URL: `/api/conversation/{id}/status`
- Purpose: Change a conversation's lifecycle status.

Request Body:
```json
{ "status": "ACTIVE" }
```

Allowed Values: `ACTIVE`, `COMPLETED`, `CANCELLED`

Success Response (200):
```json
{
  "success": true,
  "conversation": {
    "id": 123,
    "status": "COMPLETED"
  }
}
```

---

### Mark Messages as Read
- Method: PUT
- URL: `/api/conversation/{id}/read`
- Purpose: Mark all unread messages in a conversation as read for the requesting user.

Request Body:
```json
{
  "userId": 5,
  "userType": "consumer"
}
```

Success Response (200):
```json
{
  "success": true,
  "message": "Marked 3 messages as read",
  "count": 3
}
```

Download Postman desktop since local host requests only work on desktop make sure to run the project in background otherwise postman won't give any response.

## Overview
This API provides endpoints for managing service providers and consumers. It's built with Node.js, Express, and Prisma ORM, using SQLite as the database.

Base URL: `http://localhost:3000` (Development for now)
After Hojaega.pk gets deployed it will change to 'http://hojaega.pk'

## Authentication
Currently, no authentication is required for any endpoints.

## Common Response Format
All API responses follow this structure:
```json
{
  "success": boolean,
  "data": any,
  "count": number,
  "message": string
}
```

## Error Response Format
```json
{
  "success": false,
  "message": string,
  "error": string
}
```

---

## API Endpoints Summary

### Service Providers
- `POST /api/sp-create` - Create a new service provider (multipart: CNIC + profile pic)
- `GET /api/sp-list` - Get all service providers
- `GET /api/sp-get/{id}` - Get service provider by ID
- `PUT /api/sp-update/{id}` - Update service provider
- `DELETE /api/sp-delete/{id}` - Delete service provider
- `POST /api/sp-filter` - Filter service providers
- `GET /api/sp-stats` - Get service provider statistics
- `GET /api/cities` - Get unique cities
- `POST /api/sp-signin` - Sign in service provider with PIN
- `GET /api/sp/{id}/conversations` - Get all conversations for a service provider

### Consumers
- `POST /api/consumer-create` - Create a new consumer
- `POST /api/consumer-signin` - Sign in consumer with PIN
- `POST /api/forgot-password` - Reset PIN (Unified endpoint for both consumers and service providers)
- `GET /api/consumer/{id}/conversations` - Get all conversations for a consumer

### OTP
- `POST /api/otp/request` - Request an OTP code
- `POST /api/otp/verify` - Verify an OTP code
- `POST /api/otp/pin-reset-request` - Request PIN reset OTP code

### Reviews
- `POST /api/reviews` - Submit a review for a service provider
- `GET /api/reviews/provider/{id}` - Get all reviews for a service provider
- `GET /api/reviews/consumer/{id}` - Get all reviews by a consumer
- `GET /api/reviews/provider/{id}/average` - Get average rating for a service provider

#### Submit Review
POST `/api/reviews`

Request Body:
```json
{
  "serviceProviderId": 1,
  "consumerId": 2,
  "rating": 5,
  "comment": "Great service!"
}
```

Response (201 Created):
```json
{
  "id": 1,
  "serviceProviderId": 1,
  "consumerId": 2,
  "rating": 5,
  "comment": "Great service!",
  "createdAt": "2025-08-31T10:00:00.000Z"
}
```

#### Get Reviews for Provider
GET `/api/reviews/provider/{id}`

Response:
```json
[
  {
    "id": 1,
    "serviceProviderId": 1,
    "consumerId": 2,
    "rating": 5,
    "comment": "Great service!",
    "createdAt": "2025-08-31T10:00:00.000Z",
    "consumer": {
      "id": 2,
      "name": "Ahmed Ali",
      "city": "Lahore"
    }
  }
]
```

#### Get Reviews by Consumer
GET `/api/reviews/consumer/{id}`

Response:
```json
[
  {
    "id": 1,
    "serviceProviderId": 1,
    "consumerId": 2,
    "rating": 5,
    "comment": "Great service!",
    "createdAt": "2025-08-31T10:00:00.000Z",
    "serviceProvider": {
      "id": 1,
      "name": "John's Plumbing Service",
      "city": "Karachi",
      "skillset": "Plumbing, Water Heater Repair"
    }
  }
]
```

#### Get Average Rating for Provider
GET `/api/reviews/provider/{id}/average`

Response:
```json
{
  "averageRating": 4.7
}
```

### Notifications
- `GET /api/notifications` - Get notifications for a user
- `DELETE /api/notifications/{id}` - Delete notification
- `POST /api/notifications/create` - Create custom notification (admin/system use)

### Health & Documentation
- `GET /health` - Health check endpoint
- `GET /api-docs` - API documentation (Swagger UI)

---

## Notification Endpoints

### 1. Get Notifications
GET `/api/notifications`

Get all notifications for a user.

Query Parameters:
- `userId` (required): User ID
- `userType` (required): User type ("service_provider" or "consumer")

Example Request:
```
GET /api/notifications?userId=5&userType=consumer
```

Response (200):
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "recipientId": 5,
      "recipientType": "consumer",
      "title": "New message from John's Plumbing",
      "message": "Hello, I can help you with your plumbing issue...",
      "data": {
        "conversationId": 123,
        "senderId": 1,
        "senderType": "service_provider",
        "senderName": "John's Plumbing"
      },
      "status": "UNREAD",
      "isPushed": false,
      "createdAt": "2025-01-15T10:30:00.000Z"
    }
  ],
  "count": 1,
  "message": "Notifications retrieved successfully"
}
```

---

### 2. Delete Notification
DELETE `/api/notifications/{id}`

Delete a specific notification.

Path Parameters:
- `id` (required): Notification ID

Request Body:
```json
{
  "userId": 5,
  "userType": "consumer"
}
```

Response (200):
```json
{
  "success": true,
  "message": "Notification deleted"
}
```

Response (404):
```json
{
  "success": false,
  "message": "Notification not found"
}
```

---

### 3. Create Custom Notification
POST `/api/notifications/create`

Create a custom notification (admin/system use).

Request Body:
```json
{
  "recipientId": 5,
  "recipientType": "consumer",
  "title": "System Maintenance",
  "message": "The system will be under maintenance from 2-4 AM"
}
```

Response (201):
```json
{
  "success": true,
  "data": {
    "id": 1,
    "recipientId": 5,
    "recipientType": "consumer",
    "title": "System Maintenance",
    "message": "The system will be under maintenance from 2-4 AM",
    "data": {},
    "status": "UNREAD",
    "isPushed": false,
    "createdAt": "2025-01-15T10:30:00.000Z"
  },
  "message": "Notification created successfully"
}
```

#### Notification Types
- `NEW_MESSAGE`: New message received
- `NEW_CONVERSATION`: New conversation started
- `OFFER_RECEIVED`: Offer received
- `OFFER_ACCEPTED`: Offer accepted
- `OFFER_DECLINED`: Offer declined
- `PAYMENT_RECEIVED`: Payment received
- `SUBSCRIPTION_EXPIRED`: Subscription expired
- `SYSTEM_ANNOUNCEMENT`: System-wide announcements

#### Notification Status
- `UNREAD`: Notification not yet read
- `READ`: Notification has been read
- `ARCHIVED`: Notification archived (not returned in queries)

---

## Endpoints

### 1. Health Check
GET `/health`

Check if the API is running.

Response:
```json
{
  "status": "OK",
  "message": "Service Provider API is running",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "version": "1.0.0",
  "environment": "development"
}
```

---

### 2. Create Service Provider
POST `/api/sp-create`

Create a new service provider. This endpoint accepts **multipart/form-data** (not JSON) because CNIC and profile images must be uploaded as files.

**Content-Type**: `multipart/form-data`

Form Fields:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Provider's full name |
| `city` | string | Yes | City where provider operates |
| `skillset` | string | Yes | Comma-separated skills (max 3) |
| `contactNo` | string | Yes | Phone number (unique) |
| `showContactNo` | boolean | No | Publish the number on the public profile (default `true`) |
| `pin` | string | Yes | 4-digit PIN |
| `description` | string | No | Detailed description |
| `experience` | string | No | Years of experience |
| `fcmToken` | string | No | Firebase push notification token |
| `cnicFront` | file | Yes | CNIC front image |
| `cnicBack` | file | Yes | CNIC back image |
| `profilePic` | file | Yes | Profile picture |

**Image storage**: All three files (`cnicFront`, `cnicBack`, `profilePic`) are saved to the same directory (`public/uploads/cnic/`). The API stores relative paths on the service provider record:

- `cnicFrontPath` → `/uploads/cnic/{filename}`
- `cnicBackPath` → `/uploads/cnic/{filename}`
- `profilePicPath` → `/uploads/cnic/{filename}`

**Serving images**: Prefix the stored path with your API base URL, e.g. `GET /api/uploads/cnic/{filename}`.

Example Request (cURL):
```bash
curl -X POST http://localhost:3000/api/sp-create \
  -F "name=Ahmed Khan" \
  -F "city=Karachi" \
  -F "skillset=Plumbing" \
  -F "contactNo=+923001234567" \
  -F "pin=5678" \
  -F "description=Professional plumber with 5 years experience" \
  -F "experience=5 years" \
  -F "cnicFront=@/path/to/cnic-front.jpg" \
  -F "cnicBack=@/path/to/cnic-back.jpg" \
  -F "profilePic=@/path/to/profile.jpg"
```

Response (201 Created):
```json
{
  "success": true,
  "message": "Service provider created successfully",
  "data": {
    "id": 1,
    "name": "Ahmed Khan",
    "city": "Karachi",
    "skillset": "Plumbing",
    "contactNo": "+923001234567",
    "pin": "$2b$10$...",
    "description": "Professional plumber with 5 years experience",
    "experience": "5 years",
    "cnicFrontPath": "/uploads/cnic/1738123456-abc123.jpg",
    "cnicBackPath": "/uploads/cnic/1738123457-def456.jpg",
    "profilePicPath": "/uploads/cnic/1738123458-ghi789.jpg",
    "isActive": true,
    "status": 1,
    "conversationId": [],
    "createdAt": "2024-01-15T10:30:00.000Z",
    "updatedAt": "2024-01-15T10:30:00.000Z"
  }
}
```

**Computed field**: `conversationId` — array of conversation IDs for this provider. Empty on create; populated as conversations are established.

**CNIC verification**: The server runs OCR on the uploaded CNIC images to extract date of birth and verify the provider is at least 18 years old. If verification fails, the request returns `400` and an SMS may be sent asking the user to re-upload clearer images.

Validation Rules:
- `name`, `city`, `skillset`, `contactNo`, `pin`, `cnicFront`, `cnicBack`, and `profilePic` are required
- `pin` must be exactly 4 digits (0-9)
- `skillset` may contain at most 3 comma-separated skills
- `contactNo` must be unique among service providers
- CNIC images must contain a readable date of birth; registrant must be 18+

Error Responses (400):
```json
{
  "success": false,
  "message": "Both CNIC front and CNIC back images are required. Please upload clear images of your CNIC."
}
```
```json
{
  "success": false,
  "message": "Profile picture is required. Please upload a clear photo of yourself."
}
```
```json
{
  "success": false,
  "message": "You must be at least 18 years old to register."
}
```

---

### 3. List All Service Providers
GET `/api/sp-list`

Get all active service providers.

Response:
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "name": "Ahmed Khan",
      "city": "Karachi",
      "skillset": "Plumbing",
      "contactNo": "+92-300-1234567",
      "email": "ahmed@example.com",
      "description": "Professional plumber with 5 years experience",
      "experience": "5 years",
      "cnicFrontPath": "/uploads/cnic/1738123456-abc123.jpg",
      "cnicBackPath": "/uploads/cnic/1738123457-def456.jpg",
      "profilePicPath": "/uploads/cnic/1738123458-ghi789.jpg",
      "isActive": true,
      "conversationId": [6, 8, 12],
      "createdAt": "2024-01-15T10:30:00.000Z",
      "updatedAt": "2024-01-15T10:30:00.000Z"
    }
  ],
  "count": 1,
  "message": "Service providers retrieved successfully"
}
```

**Fields**: `conversationId` — array of conversation IDs for each provider. `cnicFrontPath`, `cnicBackPath`, and `profilePicPath` — relative image paths; serve via `GET /api/uploads/cnic/{filename}`.

Notes:
- Only returns active providers (`isActive: true`)
- Results are sorted by creation date (newest first)
- No pagination implemented yet

---

### 4. Get Service Provider by ID
GET `/api/sp-get/{id}`

Get a specific service provider by their ID.

Path Parameters:
- `id` - Service provider ID (number)

Example: `GET /api/sp-get/1`

Response:
```json
{
  "success": true,
  "data": {
    "id": 1,
    "name": "Ahmed Khan",
    "city": "Karachi",
    "skillset": "Plumbing",
    "contactNo": "+92-300-1234567",
    "description": "Professional plumber with 5 years experience",
    "experience": "5 years",
    "cnicFrontPath": "/uploads/cnic/1738123456-abc123.jpg",
    "cnicBackPath": "/uploads/cnic/1738123457-def456.jpg",
    "profilePicPath": "/uploads/cnic/1738123458-ghi789.jpg",
    "isActive": true,
    "conversationId": [6, 8, 12],
    "createdAt": "2024-01-15T10:30:00.000Z",
    "updatedAt": "2024-01-15T10:30:00.000Z"
  }
}
```

**Fields**: `conversationId` — array of conversation IDs for this provider. `cnicFrontPath`, `cnicBackPath`, and `profilePicPath` — relative image paths; serve via `GET /api/uploads/cnic/{filename}`.

Error Response (404):
```json
{
  "success": false,
  "message": "Service provider not found"
}
```

---

### 5. Update Service Provider
PUT `/api/sp-update/{id}`

Update an existing service provider.

Path Parameters:
- `id` - Service provider ID (number)

Request Body: JSON with the same text fields as create (`name`, `city`, `skillset`, `contactNo`, `showContactNo`, `pin`, `description`, `experience`). File uploads (CNIC, profile picture) are **not** supported on update — use `POST /api/sp-create` for initial registration only.

`showContactNo` controls whether the provider's number is published. Omit it to leave the current preference unchanged; send `false` to withhold the number. Public endpoints (`/api/sp-list`, `/api/sp-get/{id}`, `/api/sp-filter`) then omit `contactNo` entirely and return `showContactNo: false`, so clients can hide the call action. The provider's own views (`/api/sp/{id}/my-profile`, sign-in, update responses) and admin endpoints always include the number.

Example: `PUT /api/sp-update/1`

Response:
```json
{
  "success": true,
  "message": "Service provider updated successfully",
  "data": {
    "id": 1,
    "name": "Ahmed Khan Updated",
    "city": "Karachi",
    "skillset": "Plumbing",
    "contactNo": "+92-300-1234567",
    "description": "Updated description",
    "experience": "6 years",
    "isActive": true,
    "createdAt": "2024-01-15T10:30:00.000Z",
    "updatedAt": "2024-01-15T11:00:00.000Z"
  }
}
```

---

### 6. Delete Service Provider
DELETE `/api/sp-delete/{id}`

Soft delete a service provider (sets `isActive` to false).

Path Parameters:
- `id` - Service provider ID (number)

Example: `DELETE /api/sp-delete/1`

Response:
```json
{
  "success": true,
  "message": "Service provider deleted successfully"
}
```

Notes:
- This is a soft delete - the record remains in the database
- Deleted providers won't appear in list/filter results
- Can be restored by updating `isActive` to true

---

### 7. Filter Service Providers
POST `/api/sp-filter`

Advanced filtering and searching for service providers. This endpoint replaces the old city, skillset, and search endpoints.

Request Body:
```json
{
  "city": "string (optional)",
  "skillset": "string (optional)",
  "experience": "string (optional)",
  "name": "string (optional)",
  "search": "string (optional)"
}
```

All fields are optional. Use any combination you need.

#### Filter Parameters Explained:

- `city`: Exact city match (case-insensitive)
- `skillset`: Partial skillset match (case-insensitive)
- `experience`: Exact experience match
- `name`: Partial name match (case-insensitive)
- `search`: General search across name, city, and skillset (case-insensitive)

#### Usage Examples:

1. Filter by City Only:
```json
{
  "city": "Karachi"
}
```

2. Filter by Skillset Only:
```json
{
  "skillset": "plumbing"
}
```



4. Search by Name:
```json
{
  "name": "Ahmed"
}
```

5. General Search (replaces old search API):
```json
{
  "search": "plumber karachi"
}
```

6. Complex Filter:
```json
{
  "city": "Lahore",
  "skillset": "electrical",
  "experience": "3 years",
  "search": "professional"
}
```

7. Empty Body (Get All Active Providers):
```json
{}
```

Response:
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "name": "Ahmed Khan",
      "city": "Karachi",
      "skillset": "Plumbing",
      "contactNo": "+92-300-1234567",
      "description": "Professional plumber with 5 years experience",
      "experience": "5 years",
      "isActive": true,
      "createdAt": "2024-01-15T10:30:00.000Z",
      "updatedAt": "2024-01-15T10:30:00.000Z"
    }
  ],
  "count": 1,
  "message": "Filtered service providers retrieved successfully"
}
```

Filter Logic:
- All filters use AND logic (all conditions must be met)
- City and name searches are case-insensitive
- Skillset and search use partial matching with wildcards
- Only active providers are returned

---

### 8. Get Statistics
GET `/api/sp-stats`

Get statistics about service providers.

Response:
```json
{
  "success": true,
  "data": {
    "totalProviders": 10,
    "byCity": [
      {
        "city": "Karachi",
        "count": 5
      },
      {
        "city": "Lahore",
        "count": 3
      },
      {
        "city": "Islamabad",
        "count": 2
      }
    ],
    "bySkillset": [
      {
        "skillset": "Plumbing",
        "count": 4
      },
      {
        "skillset": "Electrical",
        "count": 3
      },
      {
        "skillset": "Carpentry",
        "count": 3
      }
    ]
  },
  "message": "Service provider statistics retrieved successfully"
}
```

---

### 9. Get Cities List
GET `/api/cities`

Get a list of unique cities where service providers are available.

Response:
```json
{
  "success": true,
  "data": [
    "Islamabad",
    "Karachi",
    "Lahore"
  ],
  "count": 3,
  "message": "Cities list retrieved successfully"
}
```

Notes:
- Only returns cities where active service providers exist
- Cities are sorted alphabetically (A-Z)
- No duplicate cities in the response
- Useful for populating city dropdowns or filters

---

### 10. Create Consumer
POST `/api/consumer-create`

Create a new consumer with name, city, contact number, and 4-digit PIN.

**Purpose**: Register new consumers who can use the platform to find service providers.

Request Body:
```json
{
  "name": "string (required)",
  "city": "string (required)",
  "contactNo": "string (required)",
  "pin": "string (required)"
}
```

**Request Fields**:
- `name`: Consumer's full name (required)
- `city`: Consumer's city (required)
- `contactNo`: Consumer's contact number (required, 6-15 digits with optional + prefix)
- `pin`: 4-digit PIN code (required, exactly 4 digits 0-9)

Example Request:
```json
{
  "name": "John Doe",
  "city": "Karachi",
  "contactNo": "+92-300-1234567",
  "pin": "1234"
}
```

Response (201 Created):
```json
{
  "success": true,
  "message": "Consumer created successfully",
  "data": {
    "id": 1,
    "name": "John Doe",
    "city": "Karachi",
    "contactNo": "+92-300-1234567",
    "pin": "1234",
    "createdAt": "2024-01-15T10:30:00.000Z",
    "updatedAt": "2024-01-15T10:30:00.000Z"
  }
}
```

**Validation Rules**:
- `name`, `city`, `contactNo`, and `pin` are required
- `name`, `city`, and `contactNo` cannot be empty strings
- `contactNo` must be 6-15 digits with optional + prefix
- `pin` must be exactly 4 digits (0-9)
- Consumer with same contact number cannot exist

**Error Response (400 - Validation Error)**:
```json
{
  "error": "Name, city, contact number and pin are required",
  "message": "Name, city, contact number and pin fields must be provided"
}
```

**Error Response (400 - Invalid Contact Number)**:
```json
{
  "error": "Invalid contact number format",
  "message": "Please enter a valid contact number (6-15 digits with optional + prefix)"
}
```

**Error Response (400 - Invalid PIN)**:
```json
{
  "error": "Invalid pin format",
  "message": "Pin must be exactly 4 digits (0-9)"
}
```

**Error Response (409 - Duplicate Consumer)**:
```json
{
  "error": "Contact number already exists",
  "message": "A consumer with this contact number already exists"
}
```

---

### 14. Service Provider Sign In
POST `/api/sp-signin`

Sign in an existing service provider using their 4-digit PIN.

**Purpose**: Authenticate service providers to access their account information and services.

Request Body:
```json
{
  "contactNo": "string (required)",
  "pin": "string (required, 4 digits)",
  "fcmToken": "string (optional)"
}
```

**Request Fields**:
- `contactNo`: Contact number (required)
- `pin`: 4-digit PIN code (required, exactly 4 digits 0-9)
- `fcmToken`: Firebase Cloud Messaging token for push notifications (optional)

Example Request:
```json
{
  "contactNo": "+92-300-1234567",
  "pin": "1234",
  "fcmToken": "fcm_token_here"
}
```

Response (200 OK):
```json
{
  "success": true,
  "message": "Service provider signed in successfully",
  "data": {
    "id": 1,
    "name": "Ahmed Khan",
    "city": "Karachi",
    "skillset": "Plumbing",
    "contactNo": "+92-300-1234567",
    "description": "Professional plumber with 5 years experience",
    "experience": "5 years",
    "isActive": true,
    "status": 1,
    "subscriptionStartDate": "2024-01-01T00:00:00.000Z",
    "subscriptionEndDate": "2024-02-01T00:00:00.000Z",
    "createdAt": "2024-01-15T10:30:00.000Z",
    "updatedAt": "2024-01-15T10:30:00.000Z"
  }
}
```

**Validation Rules**:
- `pin` is required
- `pin` must be exactly 4 digits (0-9)
- PIN must match an existing active service provider record
- Only active service providers (`isActive: true`) can sign in

**Error Response (400 - Validation Error)**:
```json
{
  "error": "PIN is required",
  "message": "PIN field must be provided"
}
```

**Error Response (400 - Invalid PIN)**:
```json
{
  "error": "Invalid pin format",
  "message": "PIN must be exactly 6 digits (0-9)"
}
```

**Error Response (401 - Invalid Credentials)**:
```json
{
  "error": "Invalid credentials",
  "message": "PIN is incorrect or no active service provider found with this PIN"
}
```

**Use Cases**:
- Service provider authentication before accessing services
- Account verification
- Session management
- Security validation

---

### 15. Get Service Provider Conversations
GET `/api/sp/{id}/conversations`

Get all conversations for a specific service provider.

**Purpose**: Retrieve all active conversations that a service provider is part of, including consumer details and recent messages.

Path Parameters:
- `id` - Service provider ID (number)

Example: `GET /api/sp/1/conversations`

Response:
```json
{
  "success": true,
  "data": [
    {
      "id": 6,
      "serviceProviderId": 1,
      "consumerId": 8,
      "status": "ACTIVE",
      "lastMessageAt": "2025-08-30T19:03:48.725Z",
      "createdAt": "2025-08-30T18:43:43.250Z",
      "updatedAt": "2025-08-30T19:03:48.725Z",
      "consumer": {
        "id": 8,
        "name": "John Doe",
        "city": "Karachi",
        "contactNo": "+92-300-1234567"
      },
      "messages": [
        {
          "id": 41,
          "conversationId": 6,
          "senderId": 8,
          "senderType": "consumer",
          "messageType": "GENERAL",
          "content": "hi",
          "metadata": {},
          "isRead": false,
          "createdAt": "2025-08-30T19:03:48.725Z"
        }
      ]
    }
  ],
  "count": 1,
  "message": "Service provider conversations retrieved successfully"
}
```

**Response Fields Explained**:
- `id`: Conversation ID
- `serviceProviderId`: ID of the service provider
- `consumerId`: ID of the consumer
- `status`: Conversation status (ACTIVE, COMPLETED, CANCELLED)
- `lastMessageAt`: Timestamp of the last message
- `consumer`: Consumer details (id, name, city, contactNo)
- `messages`: Array of recent messages (limited to 1 most recent message)
- `count`: Total number of conversations

**Use Cases**:
- View all conversations for a service provider
- Monitor conversation activity
- Customer relationship management
- Service provider dashboard

**Note**: The consumer name is always included in the response under `consumer.name` for easy identification and display purposes.

---

### 16. Get Consumer Conversations
GET `/api/consumer/{id}/conversations`

Get all conversations for a specific consumer.

**Purpose**: Retrieve all active conversations that a consumer is part of, including service provider details and recent messages.

Path Parameters:
- `id` - Consumer ID (number)

Example: `GET /api/consumer/1/conversations`

Response:
```json
{
  "success": true,
  "data": [
    {
      "id": 6,
      "serviceProviderId": 1,
      "consumerId": 1,
      "status": "ACTIVE",
      "lastMessageAt": "2025-08-30T19:03:48.725Z",
      "createdAt": "2025-08-30T18:43:43.250Z",
      "updatedAt": "2025-08-30T19:03:48.725Z",
      "serviceProvider": {
        "id": 1,
        "name": "Ahmed Khan",
        "city": "Karachi",
        "contactNo": "+92-300-1234567",
        "skillset": "Plumbing"
      },
      "messages": [
        {
          "id": 41,
          "conversationId": 6,
          "senderId": 1,
          "senderType": "consumer",
          "messageType": "GENERAL",
          "content": "hi",
          "metadata": {},
          "isRead": false,
          "createdAt": "2025-08-30T19:03:48.725Z"
        }
      ]
    }
  ],
  "count": 1,
  "message": "Consumer conversations retrieved successfully"
}
```

**Response Fields Explained**:
- `id`: Conversation ID
- `serviceProviderId`: ID of the service provider
- `consumerId`: ID of the consumer
- `status`: Conversation status (ACTIVE, COMPLETED, CANCELLED)
- `lastMessageAt`: Timestamp of the last message
- `serviceProvider`: Service provider details (id, name, city, contactNo, skillset)
- `messages`: Array of recent messages (limited to 1 most recent message)
- `count`: Total number of conversations

**Use Cases**:
- View all conversations for a consumer
- Monitor conversation activity
- Service provider selection
- Consumer dashboard

**Note**: The service provider name and skillset are always included in the response under `serviceProvider.name` and `serviceProvider.skillset` for easy identification and service type recognition.

---

### 17. Consumer Sign In
POST `/api/consumer-signin`

Sign in an existing consumer using their 6-digit PIN.

**Purpose**: Authenticate consumers to access their account information and services.

Request Body:
```json
{
  "pin": "string (required)"
}
```

**Request Fields**:
- `pin`: 6-digit PIN code (required, exactly 6 digits 0-9)

Example Request:
```json
{
  "pin": "123456"
}
```

Response (200 OK):
```json
{
  "success": true,
  "message": "Consumer signed in successfully",
  "data": {
    "id": 1,
    "name": "John Doe",
    "city": "Karachi",
    "pin": "123456",
    "createdAt": "2024-01-15T10:30:00.000Z",
    "updatedAt": "2024-01-15T10:30:00.000Z"
  }
}
```

**Validation Rules**:
- `pin` is required
- `pin` must be exactly 6 digits (0-9)
- PIN must match an existing consumer record

**Error Response (400 - Validation Error)**:
```json
{
  "error": "PIN is required",
  "message": "PIN field must be provided"
}
```

**Error Response (400 - Invalid PIN)**:
```json
{
  "error": "Invalid pin format",
  "message": "PIN must be exactly 6 digits (0-9)"
}
```

**Error Response (401 - Invalid Credentials)**:
```json
{
  "error": "Invalid credentials",
  "message": "Name, city, or PIN is incorrect"
}
```

**Use Cases**:
- Consumer authentication before accessing services
- Account verification
- Session management
- Security validation

---

### 18. Serve Uploaded Images (CNIC & Profile Pictures)
GET `/api/uploads/cnic/{filename}`

Serve images uploaded during service provider registration (CNIC front, CNIC back, and profile picture).

**Purpose**: Display provider profile pictures in listings and CNIC images in admin review flows.

Path Parameters:
- `filename` - Image filename returned in `cnicFrontPath`, `cnicBackPath`, or `profilePicPath` (e.g. `1738123458-ghi789.jpg`)

Example: `GET /api/uploads/cnic/1738123458-ghi789.jpg`

Response: Binary image file (JPEG, PNG, etc.)

**Notes**:
- Files are stored on disk at `public/uploads/cnic/`
- Paths on the service provider record are relative, e.g. `/uploads/cnic/{filename}` — prepend `/api` when building the full URL
- CNIC images contain sensitive PII; consider adding authentication before exposing these in production

---

### 19. Request OTP
POST `/api/otp/request`

Request an OTP code for various purposes.

Request Body:
```json
{
  "contactNo": "string (required)",
  "purpose": "SP_SIGNIN | CONSUMER_SIGNIN | GENERIC (optional, default: GENERIC)",
  "length": 6,
  "ttlSeconds": 300
}
```

Behavior:
- For `SP_SIGNIN`: OTP is generated only if the service provider with this `contactNo` exists; otherwise returns 404.
- For other purposes (e.g., `GENERIC`, `CONSUMER_SIGNIN`): If an account already exists with this `contactNo`, returns 409 and does not generate OTP.

Validation Rules:
- `contactNo` must be 6-15 digits.
- `length` is clamped between 4 and 8 (default 6).
- `ttlSeconds` is clamped between 60 and 900 (default 300 seconds).

Responses:
- 201 Created
```json
{
  "success": true,
  "message": "OTP generated",
  "data": {
    "id": 123,
    "contactNo": "922003753912",
    "purpose": "SP_SIGNIN",
    "expiresAt": "2024-01-15T10:35:00.000Z",
    "code": "123456" // Returned only in non-production environments
  }
}
```
- 404 Not Found (for `SP_SIGNIN` when account not found)
```json
{ "success": false, "message": "No account found with this contact number" }
```
- 409 Conflict (for non-`SP_SIGNIN` when account exists)
```json
{ "success": false, "message": "Account with this contact number already exists" }
```
- 400 Bad Request (validation errors)
- 500 Internal Server Error

---

### 20. Request PIN Reset OTP
POST `/api/otp/pin-reset-request`

Request a PIN reset OTP code for existing accounts.

**Purpose**: Generate and send OTP for PIN reset operations.

Request Body:
```json
{
  "contactNo": "string (required)",
  "length": "number (optional, default: 6)",
  "ttlSeconds": "number (optional, default: 300)"
}
```

**Request Fields**:
- `contactNo`: User's contact number (required, 6-15 digits)
- `length`: OTP length (optional, 4-8 digits, default: 6)
- `ttlSeconds`: OTP validity in seconds (optional, 60-900, default: 300)

**Responses**:
- 201 Created (OTP generated successfully)
```json
{
  "success": true,
  "message": "PIN reset OTP generated",
  "smsSent": true,
  "smsError": null,
  "data": {
    "id": 123,
    "contactNo": "1234567890",
    "purpose": "PIN_RESET",
    "expiresAt": "2025-08-22T18:00:00.000Z"
  }
}
```

- 400 Bad Request (validation errors)
```json
{
  "success": false,
  "message": "contactNo must be 6-15 digits"
}
```

- 404 Not Found (no account exists)
```json
{
  "success": false,
  "message": "No account found with this contact number"
}
```

- 500 Internal Server Error

**Features**:
- Only works for existing accounts (consumers or service providers)
- Automatically sends SMS via TextBee
- OTP expires after specified time (default: 5 minutes)
- Invalidates previous active OTPs for same contact/purpose

---

### 20. Verify OTP
POST `/api/otp/verify`

Verify a previously generated OTP code.

Request Body:
```json
{
  "contactNo": "string (required)",
  "purpose": "SP_SIGNIN | CONSUMER_SIGNIN | GENERIC (optional, default: GENERIC)",
  "code": "numeric string 4-8 digits (required)"
}
```

Responses:
- 200 OK
```json
{ "success": true, "message": "OTP verified" }
```
- 404 Not Found (no active OTP found)
```json
{ "success": false, "message": "No active OTP found" }
```
- 400 Bad Request (expired OTP or missing fields)
```json
{ "success": false, "message": "OTP expired" }
```
- 401 Unauthorized (invalid OTP)
```json
{ "success": false, "message": "Invalid OTP" }
```
- 500 Internal Server Error

---

## Subscription System Overview

### How Subscriptions Work

1. **New Service Provider Creation**:
   - Automatically gets 1-month subscription
   - `status` set to 1 (active)
   - `subscriptionStartDate` = current date
   - `subscriptionEndDate` = current date + 1 month

2. **Subscription Lifecycle**:
   ```
   Active (status: 1) → Expires → Pending (status: 0) → Renewed → Active again
   ```

3. **Automatic Status Updates**:
   - Pending API automatically detects expired subscriptions
   - Updates status from 1 to 0 when subscription period ends
   - No manual intervention required

### Subscription Status Values

- **1**: Active subscription (can provide services)
- **0**: Expired subscription (needs payment renewal)

### Business Benefits

- **Automated Management**: No manual subscription tracking needed
- **Payment Collection**: Clear identification of providers needing payment
- **Service Continuity**: Providers can't operate without active subscription
- **Revenue Tracking**: Monitor subscription renewals and payments
- **Customer Experience**: Clear communication about subscription status

---

### 21. Forgot Password - Reset PIN (Unified)
POST `/api/forgot-password`

Reset PIN for both consumers and service providers using OTP verification.

**Purpose**: Allow users to securely reset their PIN when they forget it using OTP verification. This unified endpoint automatically detects whether the user is a consumer or service provider.

**Step 1: Request PIN Reset OTP**
POST `/api/otp/pin-reset-request`

Request Body:
```json
{
  "contactNo": "string (required)",
  "length": "number (optional, default: 6)",
  "ttlSeconds": "number (optional, default: 300)"
}
```

**Step 2: Reset PIN with OTP**
Request Body:
```json
{
  "contactNo": "string (required)",
  "newPin": "string (required)",
  "otpCode": "string (required)"
}
```

**Request Fields**:
- `contactNo`: User's contact number (required, minimum 10 characters)
- `newPin`: New 4-digit PIN code (required, exactly 4 digits 0-9)
- `otpCode`: OTP code received via SMS (required, 4-8 digits)

**Step 1 Example - Request OTP:**
```json
{
  "contactNo": "1234567890",
  "length": 6,
  "ttlSeconds": 300
}
```

**Step 1 Response:**
```json
{
  "success": true,
  "message": "PIN reset OTP generated",
  "smsSent": true,
  "smsError": null,
  "data": {
    "id": 123,
    "contactNo": "1234567890",
    "purpose": "PIN_RESET",
    "expiresAt": "2025-08-22T18:00:00.000Z"
  }
}
```

**Step 2 Example - Reset PIN:**
```json
{
  "contactNo": "1234567890",
  "newPin": "5678",
  "otpCode": "123456"
}
```

Response (200 OK):
```json
{
  "success": true,
  "message": "PIN updated successfully",
  "userType": "consumer",
  "contactNo": "1234567890"
}
```

**Validation Rules**:
- `contactNo` and `newPin` are required
- `contactNo` must be at least 10 characters long
- `newPin` must be exactly 4 digits (0-9)
- Contact number must exist in either consumer or service provider table

**Error Response (400 - Validation Error)**:
```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "contactNo",
      "message": "Contact number is required and must be a string"
    }
  ]
}
```

**Error Response (400 - Invalid PIN)**:
```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "newPin",
      "message": "New PIN must be exactly 4 digits (0-9)"
    }
  ]
}
```

**Error Response (404 - User Not Found)**:
```json
{
  "error": "User not found",
  "message": "No user found with this contact number"
}
```

**Use Cases**:
- PIN reset for forgotten passwords
- Account recovery
- Security enhancement
- Works for both consumer and service provider accounts

**Features**:
- **Unified endpoint** - Works for both consumers and service providers
- **Automatic user type detection** - No need to specify user type
- **Smart routing** - Updates PIN in the correct table automatically
- **User type response** - Returns whether user is consumer or service provider
- **Secure PIN hashing** - PINs are hashed before storage
- **OTP verification** - Requires valid OTP before allowing PIN reset



---

## Data Models

### ServiceProvider Entity (Updated)
```typescript
interface ServiceProvider {
  id: number;                    // Auto-generated unique ID
  name: string;                  // Provider's full name
  city: string;                  // City where provider operates
  skillset: string;              // Skills/expertise area (comma-separated, max 3)
  contactNo: string;             // Phone number
  pin: string;                   // Hashed 4-digit PIN
  description?: string;          // Detailed description (optional)
  experience?: string;           // Years of experience (optional)
  cnicFrontPath?: string;        // CNIC front image path, e.g. /uploads/cnic/{filename}
  cnicBackPath?: string;         // CNIC back image path, e.g. /uploads/cnic/{filename}
  profilePicPath?: string;       // Profile picture path, e.g. /uploads/cnic/{filename}
  isActive: boolean;             // Whether provider is active
  status: number;                // 1 = active, 0 = inactive
  fcmToken?: string;             // Firebase push token (optional)
  lastLoginAt?: Date;            // Last sign-in timestamp (optional)
  consumerId?: number;           // Linked consumer account ID (optional)
  conversationId: number[];      // Array of conversation IDs (computed field)
  createdAt: Date;               // Creation timestamp
  updatedAt: Date;               // Last update timestamp
}
```

**Fields**:
- `pin`: 4-digit PIN (stored hashed with bcrypt)
- `cnicFrontPath`, `cnicBackPath`, `profilePicPath`: Relative paths to images uploaded at registration; all stored under `public/uploads/cnic/`. Access via `GET /api/uploads/cnic/{filename}`.
- `conversationId`: Array of conversation IDs that this service provider is part of (computed dynamically)

### Consumer Entity
```typescript
interface Consumer {
  id: number;                    // Auto-generated unique ID
  name: string;                  // Consumer's full name
  city: string;                  // Consumer's city
  pin: string;                   // 6-digit PIN code
  createdAt: Date;               // Creation timestamp
  updatedAt: Date;               // Last update timestamp
}
```

**Fields**:
- `name`: Consumer's full name (required)
- `city`: Consumer's city (required)
- `pin`: 6-digit PIN code for authentication (required)

---

## HTTP Status Codes

- 200 - OK (Success)
- 201 - Created (Resource created successfully)
- 400 - Bad Request (Invalid input)
- 404 - Not Found (Resource not found)
- 409 - Conflict (Duplicate contact number)
- 500 - Internal Server Error (Server error)

---

## Conversation System

### How `conversationId` Works

The `conversationId` field in service provider responses is a **computed field** that dynamically shows all conversations a service provider is part of.

**Behavior**:
1. **New Service Provider**: Initially has `conversationId: []` (empty array)
2. **Conversation Created**: When a consumer starts a conversation, the conversation ID is automatically added to the service provider's `conversationId` array
3. **Real-time Updates**: The array updates automatically as conversations are created, completed, or cancelled
4. **Dynamic Computation**: No database storage required - computed on-demand when service provider data is retrieved

**Use Cases**:
- **Service Provider Dashboard**: View all active conversations
- **Customer Management**: Track ongoing service requests
- **Analytics**: Monitor conversation activity and engagement
- **Notifications**: Alert service providers about new conversations

**Example Response**:
```json
{
  "success": true,
  "data": {
    "id": 1,
    "name": "Ahmed Khan",
    "city": "Karachi",
    "skillset": "Plumbing",
    "conversationId": [6, 8, 12], // 3 active conversations
    // ... other fields
  }
}
```

---

## Notes

- All timestamps are in ISO 8601 format
- City searches are case-insensitive
- The API automatically handles soft deletes
- No pagination implemented yet (returns all results)
- CORS is enabled for localhost development
- Database is SQLite (file-based, no separate server needed)

---


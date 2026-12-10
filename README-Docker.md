# Docker Deployment Guide for Aegis Cyber Security Dashboard

This guide provides instructions for containerizing and deploying the Aegis Cyber Security Dashboard using Docker.

## 🐳 Docker Files Overview

- **Dockerfile**: Multi-stage production build with Nginx
- **Dockerfile.dev**: Development container with hot reloading
- **docker-compose.yml**: Complete orchestration setup
- **nginx.conf**: Production Nginx configuration
- **nginx-proxy.conf**: Reverse proxy configuration for scaling
- **.dockerignore**: Optimized build context

## 🚀 Quick Start

### Production Deployment

```bash
# Build and start production services
docker-compose up --build

# Access the application
open http://localhost:3000
```

### Development Environment

```bash
# Start development environment with hot reloading
docker-compose --profile dev up --build aegis-dev

# Access the development server
open http://localhost:5173
```

## 📋 Available Services

### Core Services
- **aegis-dashboard**: Main application (production)
- **aegis-dev**: Development server with hot reloading
- **redis**: Caching and session management
- **nginx-proxy**: Reverse proxy for production scaling

### Service Profiles
- **Default**: Core application services
- **dev**: Development services
- **production**: Full production stack with reverse proxy

## 🔧 Configuration

### Environment Variables

Create a `.env` file in the project root:

```env
# Application
NODE_ENV=production
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key

# Redis
REDIS_PASSWORD=your_redis_password

# Security (for production)
SSL_CERT_PATH=/etc/nginx/ssl/cert.pem
SSL_KEY_PATH=/etc/nginx/ssl/key.pem
```

### Build Arguments

```bash
# Custom build with specific Node version
docker build --build-arg NODE_VERSION=18 -t aegis-dashboard:custom .

# Build for different environments
docker build --target production -t aegis-dashboard:prod .
docker build --target development -t aegis-dashboard:dev .
```

## 🏗️ Build Process

### Automated Build Script

```bash
# Make script executable and run
chmod +x docker-build.sh
./docker-build.sh
```

### Manual Build Commands

```bash
# Production build
docker build -t aegis-dashboard:latest --target production .

# Development build
docker build -f Dockerfile.dev -t aegis-dashboard:dev .

# Multi-platform build (for deployment)
docker buildx build --platform linux/amd64,linux/arm64 -t aegis-dashboard:latest .
```

## 🌐 Deployment Scenarios

### 1. Single Container (Development)

```bash
docker run -p 3000:80 \
  -e VITE_SUPABASE_URL=https://your-project-ref.supabase.co \
  -e VITE_SUPABASE_ANON_KEY=your_key \
  aegis-dashboard:latest
```

### 2. Docker Compose (Recommended)

```bash
# Production with all services
docker-compose --profile production up -d

# Development mode
docker-compose --profile dev up
```

### 3. Kubernetes Deployment

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: aegis-dashboard
spec:
  replicas: 3
  selector:
    matchLabels:
      app: aegis-dashboard
  template:
    metadata:
      labels:
        app: aegis-dashboard
    spec:
      containers:
      - name: aegis-dashboard
        image: aegis-dashboard:latest
        ports:
        - containerPort: 80
        env:
        - name: VITE_SUPABASE_URL
          value: "https://your-project-ref.supabase.co"
        - name: VITE_SUPABASE_ANON_KEY
          valueFrom:
            secretKeyRef:
              name: supabase-secrets
              key: anon-key
```

## 🔒 Security Features

### Container Security
- Non-root user execution
- Minimal base images (Alpine Linux)
- Security headers in Nginx configuration
- Rate limiting for API endpoints
- Content Security Policy (CSP) headers

### Network Security
- Isolated Docker networks
- Redis password protection
- SSL/TLS support ready
- Reverse proxy configuration

## 📊 Monitoring & Health Checks

### Health Check Endpoints
- Application: `http://localhost:3000/health`
- Development: `http://localhost:5173/health`

### Docker Health Checks
```bash
# Check container health
docker ps --format "table {{.Names}}\t{{.Status}}"

# View health check logs
docker inspect --format='{{json .State.Health}}' aegis-dashboard
```

### Logging
```bash
# View application logs
docker-compose logs -f aegis-dashboard

# View specific service logs
docker-compose logs -f redis
```

## 🔄 CI/CD Integration

### GitHub Actions Example

```yaml
name: Build and Deploy
on:
  push:
    branches: [main]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
    - uses: actions/checkout@v3
    
    - name: Build Docker image
      run: |
        docker build -t aegis-dashboard:${{ github.sha }} .
        docker tag aegis-dashboard:${{ github.sha }} aegis-dashboard:latest
    
    - name: Run tests in container
      run: |
        docker run --rm aegis-dashboard:${{ github.sha }} pnpm test
    
    - name: Push to registry
      run: |
        echo ${{ secrets.DOCKER_PASSWORD }} | docker login -u ${{ secrets.DOCKER_USERNAME }} --password-stdin
        docker push aegis-dashboard:${{ github.sha }}
        docker push aegis-dashboard:latest
```

## 🛠️ Troubleshooting

### Common Issues

1. **Port conflicts**
   ```bash
   # Check port usage
   lsof -i :3000
   
   # Use different ports
   docker-compose up --scale aegis-dashboard=0
   docker run -p 3001:80 aegis-dashboard:latest
   ```

2. **Build failures**
   ```bash
   # Clear Docker cache
   docker system prune -a
   
   # Rebuild without cache
   docker-compose build --no-cache
   ```

3. **Permission issues**
   ```bash
   # Fix file permissions
   sudo chown -R $USER:$USER .
   chmod +x docker-build.sh
   ```

### Performance Optimization

```bash
# Multi-stage build optimization
docker build --target production -t aegis-dashboard:optimized .

# Resource limits
docker run --memory=512m --cpus=1.0 aegis-dashboard:latest

# Docker Compose resource limits
# Add to docker-compose.yml:
# deploy:
#   resources:
#     limits:
#       memory: 512M
#       cpus: '1.0'
```

## 📚 Additional Resources

- [Docker Best Practices](https://docs.docker.com/develop/best-practices/)
- [Nginx Configuration Guide](https://nginx.org/en/docs/)
- [Supabase Docker Integration](https://supabase.com/docs/guides/self-hosting/docker)
- [React Production Deployment](https://create-react-app.dev/docs/deployment/)

## 🤝 Contributing

When adding new Docker configurations:

1. Test both development and production builds
2. Update this README with new features
3. Ensure security best practices
4. Add appropriate health checks
5. Update CI/CD pipelines if needed
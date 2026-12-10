#!/bin/bash

# Docker build script for Aegis Cyber Security Dashboard
set -e

echo "🚀 Building Aegis Cyber Security Dashboard Docker Images..."

# Build production image
echo "📦 Building production image..."
docker build -t aegis-dashboard:latest -t aegis-dashboard:production --target production .

# Build development image
echo "🔧 Building development image..."
docker build -f Dockerfile.dev -t aegis-dashboard:dev --target development .

echo "✅ Docker images built successfully!"

# Show built images
echo "📋 Built images:"
docker images | grep aegis-dashboard

echo ""
echo "🎯 Usage:"
echo "  Production: docker-compose up aegis-dashboard"
echo "  Development: docker-compose --profile dev up aegis-dev"
echo "  Full stack: docker-compose --profile production up"
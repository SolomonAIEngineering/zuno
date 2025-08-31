#!/bin/bash

echo "Testing Zuno API with Scalar Integration"
echo "========================================="
echo ""

BASE_URL="http://localhost:8787"

echo "1. Testing OpenAPI spec endpoint..."
curl -s "$BASE_URL/api/v1/openapi.json" | head -20
echo ""

echo "2. Testing health endpoint..."
curl -s "$BASE_URL/api/v1/health" | jq '.'
echo ""

echo "3. Available documentation endpoints:"
echo "   - Main Docs: $BASE_URL/docs"
echo "   - Reference: $BASE_URL/reference"
echo "   - OpenAPI JSON: $BASE_URL/api/v1/openapi.json"
echo "   - Swagger Redirect: $BASE_URL/swagger"
echo ""

echo "Open your browser to view the interactive documentation:"
echo "  open $BASE_URL/docs"
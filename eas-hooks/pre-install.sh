#!/bin/bash
echo "Writing google-services.json..."
echo "$GOOGLE_SERVICES_JSON" > ./android/app/google-services.json
echo "✓ Done"
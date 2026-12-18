# Debian-based Node (not Alpine): the smart feed's model runtime (onnxruntime) needs glibc.
FROM node:20-bookworm-slim

# Set the working directory inside the container
WORKDIR /app

# Copy package files and install dependencies
COPY package*.json ./
RUN npm install

# Copy the rest of your server code
COPY . .

# The smart feed model downloads here once; docker-compose keeps it in a volume
ENV MODEL_CACHE_DIR=/app/.model-cache

# Expose the port your app runs on
EXPOSE 8080

# Start the application
CMD ["node", "app.js"]

# Debian-based Node (not Alpine): the smart feed's model runtime (onnxruntime) needs glibc.
FROM node:20-bookworm-slim

# Set the working directory inside the container
WORKDIR /app

# Copy package files and install dependencies
# CPU only: don't download the large CUDA (GPU) files the model runtime offers
ENV ONNXRUNTIME_NODE_INSTALL=skip

# Live libraries only: dev tools (nodemon, type files) are not needed to run the server
COPY package*.json ./
RUN npm install --omit=dev

# Copy the rest of your server code
COPY . .

# The smart feed model downloads here once; docker-compose keeps it in a volume
ENV MODEL_CACHE_DIR=/app/.model-cache

# Expose the port your app runs on
EXPOSE 8080

# Start the application
CMD ["node", "app.js"]

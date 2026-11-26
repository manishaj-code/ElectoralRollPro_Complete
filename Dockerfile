FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv python3-pip libgomp1 libglib2.0-0 libgl1 libsm6 libxext6 libxrender1  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY requirements.txt ./
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --upgrade pip && /opt/venv/bin/pip install -r requirements.txt
ENV PATH="/opt/venv/bin:$PATH"
COPY . .
RUN npm run build
ENV NODE_ENV=production
EXPOSE 10000
CMD ["npm","start"]

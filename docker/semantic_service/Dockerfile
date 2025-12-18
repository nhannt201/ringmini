FROM python:3.10-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt ./
RUN apt-get update && apt-get install -y --no-install-recommends gcc build-essential git && \
    pip install --no-cache-dir -r requirements.txt && \
    apt-get remove -y gcc build-essential git && apt-get autoremove -y && rm -rf /var/lib/apt/lists/* /root/.cache

COPY app.py ./

EXPOSE 8082

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8082"]

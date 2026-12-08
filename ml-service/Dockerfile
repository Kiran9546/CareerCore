# CareerCore ML service
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
# The image needs a trained model. The build context is ml-service/ only, so
# the training data's seed files (server/seed/*.json) are not available here:
# train first (python notebooks/generate_dataset.py && python
# notebooks/train_model.py, from ml-service/), then build. Render's native
# Python deploy (render.yaml) trains during its own build and needs no image.
RUN test -f artifacts/career_rf_v1.joblib || (echo "artifacts/career_rf_v1.joblib is missing: train the model before building this image (see the comment above)." && exit 1)
EXPOSE 5000
# One worker: the model takes about 240 MB in memory, so two would not fit a
# 512 MB host. The model loads in the background after start-up (app.py), and
# the longer timeout covers a slow first prediction on a small CPU.
CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "1", "--timeout", "120", "app:app"]

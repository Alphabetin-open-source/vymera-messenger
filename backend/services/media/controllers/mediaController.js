const AWS = require('aws-sdk');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const mediaService = require('../services/mediaService');
const { logManualAudit } = require('../../../shared/middleware/auditLogger');

const s3Configured = !!(
  process.env.AWS_ACCESS_KEY_ID &&
  process.env.AWS_SECRET_ACCESS_KEY &&
  process.env.AWS_S3_BUCKET
);

const s3 = s3Configured
  ? new AWS.S3({
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      region: process.env.AWS_REGION || 'us-east-1',
    })
  : null;

const uploadsDir = path.join(__dirname, '..', '..', '..', 'uploads');
if (!s3Configured && !fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const sanitizeName = (name = 'file') => name.replace(/[^a-zA-Z0-9._-]/g, '_');

const publicOrigin = (req) => {
  const fromEnv = process.env.PUBLIC_URL || process.env.API_PUBLIC_URL;
  if (fromEnv) return String(fromEnv).replace(/\/$/, '').replace(/\/api$/, '');
  const forwarded = req.get('x-forwarded-host') || req.get('host') || '';
  const host = String(forwarded).split(',')[0].trim();
  if (host.includes('vymera.app')) return `https://${host}`;
  return 'https://api.vymera.app';
};

const uploadLocal = (file, folder, req) => {
  const dir = path.join(uploadsDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  const filename = `${uuidv4()}-${sanitizeName(file.originalname)}`;
  fs.writeFileSync(path.join(dir, filename), file.buffer);
  return `${publicOrigin(req)}/uploads/${folder}/${filename}`;
};

const uploadToS3 = async (file, folder) => {
  const key = `${folder}/${uuidv4()}-${file.originalname}`;

  const params = {
    Bucket: process.env.AWS_S3_BUCKET,
    Key: key,
    Body: file.buffer,
    ContentType: file.mimetype
  };

  const result = await s3.upload(params).promise();
  return result.Location;
};

const storeFile = async (file, folder, req) =>
  s3Configured ? uploadToS3(file, folder) : uploadLocal(file, folder, req);

exports.uploadMedia = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }
    
    const url = await storeFile(req.file, 'media', req);
    
    res.json({ 
      success: true, 
      message: 'Media uploaded successfully',
      url,
      metadata: {
        fileName: req.file.originalname,
        fileSize: req.file.size,
        mimeType: req.file.mimetype
      }
    });
  } catch (error) {
    console.error('Upload media error:', error);
    res.status(500).json({ success: false, message: 'Failed to upload media' });
  }
};

exports.uploadImage = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No image uploaded' });
    }
    
    const url = await storeFile(req.file, 'images', req);
    
    res.json({ 
      success: true, 
      message: 'Image uploaded successfully',
      url,
      metadata: {
        fileName: req.file.originalname,
        fileSize: req.file.size,
        mimeType: req.file.mimetype
      }
    });
  } catch (error) {
    console.error('Upload image error:', error);
    res.status(500).json({ success: false, message: 'Failed to upload image' });
  }
};

exports.uploadVideo = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No video uploaded' });
    }
    
    const url = await storeFile(req.file, 'videos', req);
    
    res.json({ 
      success: true, 
      message: 'Video uploaded successfully',
      url,
      metadata: {
        fileName: req.file.originalname,
        fileSize: req.file.size,
        mimeType: req.file.mimetype
      }
    });
  } catch (error) {
    console.error('Upload video error:', error);
    res.status(500).json({ success: false, message: 'Failed to upload video' });
  }
};

exports.uploadAudio = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No audio uploaded' });
    }
    
    const url = await storeFile(req.file, 'audio', req);
    
    res.json({ 
      success: true, 
      message: 'Audio uploaded successfully',
      url,
      metadata: {
        fileName: req.file.originalname,
        fileSize: req.file.size,
        mimeType: req.file.mimetype
      }
    });
  } catch (error) {
    console.error('Upload audio error:', error);
    res.status(500).json({ success: false, message: 'Failed to upload audio' });
  }
};

exports.uploadDocument = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No document uploaded' });
    }
    
    const url = await storeFile(req.file, 'documents', req);
    
    res.json({ 
      success: true, 
      message: 'Document uploaded successfully',
      url,
      metadata: {
        fileName: req.file.originalname,
        fileSize: req.file.size,
        mimeType: req.file.mimetype
      }
    });
  } catch (error) {
    console.error('Upload document error:', error);
    res.status(500).json({ success: false, message: 'Failed to upload document' });
  }
};

exports.getMedia = async (req, res) => {
  try {
    const { mediaId } = req.params;
    // Implementation for retrieving media from S3
    res.json({ success: true, message: 'Get media not implemented yet' });
  } catch (error) {
    console.error('Get media error:', error);
    res.status(500).json({ success: false, message: 'Failed to get media' });
  }
};

exports.deleteMedia = async (req, res) => {
  try {
    const { mediaId } = req.params;
    // Implementation for deleting media from S3
    res.json({ success: true, message: 'Delete media not implemented yet' });
  } catch (error) {
    console.error('Delete media error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete media' });
  }
};

exports.compressImage = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No image uploaded' });
    }
    
    const { quality = 80, maxWidth = 1920, maxHeight = 1080 } = req.body;
    
    const compressed = await mediaService.compressImage(req.file.buffer, {
      quality: parseInt(quality),
      maxWidth: parseInt(maxWidth),
      maxHeight: parseInt(maxHeight)
    });
    
    // Upload compressed image to S3
    const key = `media/compressed/${uuidv4()}.jpg`;
    const uploadResult = await mediaService.uploadToS3(compressed.buffer, key, req.file.mimetype);
    
    // Log the action
    if (req.user?.id) {
      await logManualAudit({
        userId: req.user.id,
        action: 'compress_image',
        resourceType: 'media',
        details: JSON.stringify({
          originalSize: compressed.originalSize,
          compressedSize: compressed.compressedSize,
          compressionRatio: compressed.compressionRatio
        }),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'info',
        category: 'media',
        tags: ['compression', 'image']
      });
    }
    
    res.json({
      success: true,
      message: 'Image compressed successfully',
      url: uploadResult.location,
      key: uploadResult.key,
      metadata: {
        originalSize: compressed.originalSize,
        compressedSize: compressed.compressedSize,
        compressionRatio: compressed.compressionRatio,
        format: compressed.format
      }
    });
  } catch (error) {
    console.error('Compress image error:', error);
    res.status(500).json({ success: false, message: 'Failed to compress image' });
  }
};

exports.compressVideo = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No video uploaded' });
    }
    
    const { resolution = '1280x720', bitrate = '5000000', frameRate = '30' } = req.body;
    
    // Upload original video to S3
    const originalKey = `media/videos/original/${uuidv4()}-${req.file.originalname}`;
    await mediaService.uploadToS3(req.file.buffer, originalKey, req.file.mimetype);
    
    // Start transcoding job
    const transcodeResult = await mediaService.transcodeVideo(originalKey, {
      resolution,
      bitrate,
      frameRate
    });
    
    // Log the action
    if (req.user?.id) {
      await logManualAudit({
        userId: req.user.id,
        action: 'transcode_video',
        resourceType: 'media',
        details: JSON.stringify({
          originalKey,
          jobId: transcodeResult.jobId,
          resolution,
          bitrate
        }),
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        severity: 'info',
        category: 'media',
        tags: ['transcoding', 'video']
      });
    }
    
    res.json({
      success: true,
      message: 'Video transcoding started',
      jobId: transcodeResult.jobId,
      status: transcodeResult.status,
      output: transcodeResult.output,
      originalKey
    });
  } catch (error) {
    console.error('Compress video error:', error);
    res.status(500).json({ success: false, message: 'Failed to transcode video' });
  }
};

exports.getTranscodeStatus = async (req, res) => {
  try {
    const { jobId } = req.params;
    
    const status = await mediaService.getTranscodeJobStatus(jobId);
    
    res.json({
      success: true,
      status
    });
  } catch (error) {
    console.error('Get transcode status error:', error);
    res.status(500).json({ success: false, message: 'Failed to get transcode status' });
  }
};

exports.generateThumbnail = async (req, res) => {
  try {
    const { videoKey, timestamp = '00:00:01' } = req.body;
    
    const thumbnail = await mediaService.generateThumbnail(videoKey, timestamp);
    
    res.json({
      success: true,
      thumbnail
    });
  } catch (error) {
    console.error('Generate thumbnail error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate thumbnail' });
  }
};

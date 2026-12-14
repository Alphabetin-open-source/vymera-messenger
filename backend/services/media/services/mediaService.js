const AWS = require('aws-sdk');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

/**
 * Media Compression and Transcoding Service
 * Handles image/video compression and format conversion using AWS MediaConvert
 */

// Initialize AWS clients
const s3 = new AWS.S3({
  region: process.env.AWS_REGION || 'us-east-1',
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
});

const mediaConvert = new AWS.MediaConvert({
  region: process.env.AWS_REGION || 'us-east-1',
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  endpoint: process.env.MEDIACONVERT_ENDPOINT // Required for MediaConvert
});

/**
 * Compress image using sharp (if available) or basic compression
 */
async function compressImage(imageBuffer, options = {}) {
  try {
    const {
      quality = 80,
      maxWidth = 1920,
      maxHeight = 1080,
      format = 'jpeg'
    } = options;
    
    // If sharp is available, use it for better compression
    let sharp;
    try {
      sharp = require('sharp');
    } catch (e) {
      // Fallback to basic compression
      return basicImageCompression(imageBuffer, quality);
    }
    
    let image = sharp(imageBuffer);
    
    // Get metadata
    const metadata = await image.metadata();
    
    // Resize if needed
    if (metadata.width > maxWidth || metadata.height > maxHeight) {
      image = image.resize(maxWidth, maxHeight, {
        fit: 'inside',
        withoutEnlargement: true
      });
    }
    
    // Convert format and compress
    const compressed = await image
      .toFormat(format, { quality })
      .toBuffer();
    
    return {
      buffer: compressed,
      originalSize: imageBuffer.length,
      compressedSize: compressed.length,
      compressionRatio: ((imageBuffer.length - compressed.length) / imageBuffer.length * 100).toFixed(2) + '%',
      format
    };
  } catch (error) {
    console.error('Error compressing image:', error);
    throw error;
  }
}

/**
 * Basic image compression (fallback)
 */
function basicImageCompression(imageBuffer, quality) {
  // This is a simplified fallback - in production, you'd want proper image processing
  return {
    buffer: imageBuffer,
    originalSize: imageBuffer.length,
    compressedSize: imageBuffer.length,
    compressionRatio: '0%',
    format: 'original'
  };
}

/**
 * Create video transcoding job using AWS MediaConvert
 */
async function transcodeVideo(videoKey, options = {}) {
  try {
    const {
      outputFormat = 'mp4',
      resolution = '1280x720',
      bitrate = '5000000',
      frameRate = '30'
    } = options;
    
    const inputBucket = process.env.AWS_S3_BUCKET;
    const outputBucket = process.env.AWS_S3_BUCKET;
    
    const jobSettings = {
      Role: process.env.MEDIACONVERT_ROLE_ARN,
      Settings: {
        Inputs: [
          {
            FileInput: `s3://${inputBucket}/${videoKey}`,
            VideoSelector: {},
            AudioSelectors: {
              AudioSelector1: {
                DefaultSelection: 'DEFAULT'
              }
            }
          }
        ],
        OutputGroups: [
          {
            Name: 'File Group',
            OutputGroupSettings: {
              Type: 'FILE_GROUP_SETTINGS',
              FileGroupSettings: {
                Destination: `s3://${outputBucket}/transcoded/`
              }
            },
            Outputs: [
              {
                VideoDescription: {
                  Width: parseInt(resolution.split('x')[0]),
                  Height: parseInt(resolution.split('x')[1]),
                  CodecSettings: {
                    H264Settings: {
                      Bitrate: parseInt(bitrate),
                      FrameRate: {
                        FixedFrameRate: {
                          FrameRateNumerator: parseInt(frameRate),
                          FrameRateDenominator: 1
                        }
                      }
                    }
                  }
                },
                AudioDescriptions: [
                  {
                    CodecSettings: {
                      AacSettings: {
                        Bitrate: 128000,
                        CodingMode: 'CODING_MODE_2_0',
                        SampleRate: 48000
                      }
                    }
                  }
                ],
                ContainerSettings: {
                  Container: outputFormat.toUpperCase()
                }
              }
            ]
          }
        ]
      }
    };
    
    const job = await mediaConvert.createJob(jobSettings).promise();
    
    return {
      jobId: job.Job.Id,
      status: job.Job.Status,
      input: videoKey,
      output: `transcoded/${path.parse(videoKey).name}.${outputFormat}`
    };
  } catch (error) {
    console.error('Error transcoding video:', error);
    throw error;
  }
}

/**
 * Get transcoding job status
 */
async function getTranscodeJobStatus(jobId) {
  try {
    const job = await mediaConvert.getJob({ Id: jobId }).promise();
    
    return {
      jobId: job.Job.Id,
      status: job.Job.Status,
      progress: job.Job.JobPercentComplete || 0,
      output: job.Job.OutputGroupDetails?.[0]?.OutputDetails?.[0]?.OutputFilePaths?.[0],
      error: job.Job.ErrorMessage
    };
  } catch (error) {
    console.error('Error getting job status:', error);
    throw error;
  }
}

/**
 * Upload file to S3
 */
async function uploadToS3(fileBuffer, key, contentType) {
  try {
    const params = {
      Bucket: process.env.AWS_S3_BUCKET,
      Key: key,
      Body: fileBuffer,
      ContentType: contentType
    };
    
    const result = await s3.upload(params).promise();
    
    return {
      location: result.Location,
      key: result.Key,
      bucket: result.Bucket
    };
  } catch (error) {
    console.error('Error uploading to S3:', error);
    throw error;
  }
}

/**
 * Download file from S3
 */
async function downloadFromS3(key) {
  try {
    const params = {
      Bucket: process.env.AWS_S3_BUCKET,
      Key: key
    };
    
    const result = await s3.getObject(params).promise();
    
    return result.Body;
  } catch (error) {
    console.error('Error downloading from S3:', error);
    throw error;
  }
}

/**
 * Generate thumbnail from video
 */
async function generateThumbnail(videoKey, timestamp = '00:00:01') {
  try {
    // This would typically use FFmpeg or AWS MediaConvert
    // For now, return a placeholder response
    return {
      thumbnailKey: `thumbnails/${path.parse(videoKey).name}.jpg`,
      timestamp
    };
  } catch (error) {
    console.error('Error generating thumbnail:', error);
    throw error;
  }
}

/**
 * Process media file (compress image or transcode video)
 */
async function processMedia(file, options = {}) {
  try {
    const { type, buffer, originalName } = file;
    
    if (type.startsWith('image/')) {
      // Compress image
      const compressed = await compressImage(buffer, options);
      
      // Upload to S3
      const key = `media/images/${uuidv4()}.${compressed.format}`;
      const uploadResult = await uploadToS3(compressed.buffer, key, type);
      
      return {
        type: 'image',
        originalSize: compressed.originalSize,
        compressedSize: compressed.compressedSize,
        compressionRatio: compressed.compressionRatio,
        location: uploadResult.location,
        key: uploadResult.key
      };
    } else if (type.startsWith('video/')) {
      // Upload original video to S3 first
      const originalKey = `media/videos/original/${uuidv4()}.${path.extname(originalName)}`;
      await uploadToS3(buffer, originalKey, type);
      
      // Start transcoding job
      const transcodeResult = await transcodeVideo(originalKey, options);
      
      return {
        type: 'video',
        originalKey: originalKey,
        jobId: transcodeResult.jobId,
        status: transcodeResult.status,
        output: transcodeResult.output
      };
    } else {
      throw new Error('Unsupported media type');
    }
  } catch (error) {
    console.error('Error processing media:', error);
    throw error;
  }
}

/**
 * Get media info
 */
async function getMediaInfo(key) {
  try {
    const params = {
      Bucket: process.env.AWS_S3_BUCKET,
      Key: key
    };
    
    const result = await s3.headObject(params).promise();
    
    return {
      key,
      size: result.ContentLength,
      contentType: result.ContentType,
      lastModified: result.LastModified,
      metadata: result.Metadata
    };
  } catch (error) {
    console.error('Error getting media info:', error);
    throw error;
  }
}

/**
 * Delete media from S3
 */
async function deleteMedia(key) {
  try {
    const params = {
      Bucket: process.env.AWS_S3_BUCKET,
      Key: key
    };
    
    await s3.deleteObject(params).promise();
    
    return { success: true };
  } catch (error) {
    console.error('Error deleting media:', error);
    throw error;
  }
}

module.exports = {
  compressImage,
  transcodeVideo,
  getTranscodeJobStatus,
  uploadToS3,
  downloadFromS3,
  generateThumbnail,
  processMedia,
  getMediaInfo,
  deleteMedia
};

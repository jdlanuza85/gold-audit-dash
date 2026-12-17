export interface DriveFolderResult {
  folderId: string;
  folderName: string;
  folderUrl: string;
}

export interface DriveUploadResult {
  id: string;
  name: string;
  webViewLink: string;
  formattedRef: string;
}

export async function createAdminEvidenceFolder(
  accessToken: string,
  folderName = 'Operations Excellence Audit Evidence Repository'
): Promise<DriveFolderResult> {
  const res = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive folder creation failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { id: string; name: string; webViewLink?: string };
  return {
    folderId: data.id,
    folderName: data.name,
    folderUrl: data.webViewLink || `https://drive.google.com/drive/folders/${data.id}`,
  };
}

export async function shareDriveFolderWithUser(
  accessToken: string,
  folderId: string,
  email: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}/permissions?sendNotificationEmail=false`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'user',
        role: 'writer',
        emailAddress: email,
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Unable to share Drive folder with ${email}: ${errText}`);
  }
}

async function performMultipartUpload(
  accessToken: string,
  file: File,
  parentFolderId?: string
): Promise<{ id: string; name: string; webViewLink: string }> {
  const metadata: Record<string, unknown> = {
    name: `${Date.now()}_${file.name}`,
    mimeType: file.type || 'image/jpeg',
  };
  if (parentFolderId) {
    metadata.parents = [parentFolderId];
  }

  const boundary = `oea_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const metaPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`;
  const fileHeader = `--${boundary}\r\nContent-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`;
  const closing = `\r\n--${boundary}--`;

  const fileBuffer = await file.arrayBuffer();
  const bodyBlob = new Blob([metaPart, fileHeader, fileBuffer, closing], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: bodyBlob,
    }
  );

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`Drive upload error (${res.status}): ${text}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  const data = (await res.json()) as { id: string; name: string; webViewLink?: string };
  return {
    id: data.id,
    name: data.name,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
  };
}

export async function compressImageForDrive(
  file: File,
  maxDimension = 1600,
  quality = 0.78
): Promise<File> {
  if (
    typeof document === 'undefined' ||
    !file.type.startsWith('image/') ||
    file.type === 'image/svg+xml' ||
    file.type === 'image/gif' ||
    file.size <= 200 * 1024
  ) {
    return file;
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });
    URL.revokeObjectURL(objectUrl);

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const targetWidth = Math.max(1, Math.round(img.width * scale));
    const targetHeight = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality)
    );
    if (!blob || blob.size >= file.size) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}

export async function uploadPhotoToDrive(
  accessToken: string,
  file: File,
  adminFolderId?: string
): Promise<DriveUploadResult> {
  const preparedFile = await compressImageForDrive(file);
  let uploaded: { id: string; name: string; webViewLink: string };

  if (adminFolderId) {
    try {
      uploaded = await performMultipartUpload(accessToken, preparedFile, adminFolderId);
    } catch (err) {
      const status = (err as { status?: number }).status;
      // Fallback to user's Drive if folder permission hasn't synced yet
      if (status === 403 || status === 404) {
        uploaded = await performMultipartUpload(accessToken, preparedFile);
      } else {
        throw err;
      }
    }
  } else {
    uploaded = await performMultipartUpload(accessToken, preparedFile);
  }

  // Ensure authorized reviewers can view the uploaded evidence link
  try {
    await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}/permissions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'anyone',
          role: 'reader',
        }),
      }
    );
  } catch {
    // Non-fatal if organization policy restricts anyone-with-link
  }

  return {
    id: uploaded.id,
    name: file.name,
    webViewLink: uploaded.webViewLink,
    formattedRef: `${file.name} | ${uploaded.webViewLink}`,
  };
}

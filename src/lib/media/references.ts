import { env } from "@/config/env";
import { AboutUs } from "@/models/AboutUs";
import { Bank } from "@/models/Bank";
import { Banner } from "@/models/Banner";
import { Brand } from "@/models/Brand";
import { Category } from "@/models/Category";
import { Faq } from "@/models/Faq";
import { Notification } from "@/models/Notification";
import { Product } from "@/models/Product";
import { Review } from "@/models/Review";
import { SocialLinks } from "@/models/SocialLinks";
import { Terms } from "@/models/Terms";

const SAFE_MEDIA_KEY = /^[a-z0-9-]+\/[a-f0-9-]+\.webp$/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&");
}

/**
 * Checks every collection that can persist a media key, media URL, or rich-text URL.
 * Native collection queries intentionally bypass Product's soft-delete query middleware:
 * soft-deleted products remain restorable and therefore still own their images.
 */
export async function isMediaKeyReferenced(publicId: string): Promise<boolean> {
  if (!SAFE_MEDIA_KEY.test(publicId)) return true;

  const mediaUrl = `${env.MEDIA_PUBLIC_BASE_URL.replace(/\/+$/, "")}/${publicId}`;
  const embeddedUrl = { $regex: escapeRegExp(mediaUrl) };

  const references = await Promise.all([
    Product.collection.findOne({
      $or: [
        { "images.publicId": publicId },
        { "images.url": mediaUrl },
        { description: embeddedUrl },
        { technicalDescription: embeddedUrl },
        { "seo.title": embeddedUrl },
        { "seo.description": embeddedUrl },
      ],
    } as never),
    Banner.collection.findOne({ $or: [{ imagePublicId: publicId }, { imageUrl: mediaUrl }, { href: mediaUrl }] } as never),
    Brand.collection.findOne({ $or: [{ imagePublicId: publicId }, { imageUrl: mediaUrl }] } as never),
    Category.collection.findOne({ $or: [{ imagePublicId: publicId }, { imageUrl: mediaUrl }] } as never),
    // Review deletion is soft and has no restore, so a deleted review does not keep its images.
    Review.collection.findOne({
      deletedAt: null,
      $or: [{ "images.publicId": publicId }, { "images.url": mediaUrl }],
    } as never),
    Bank.collection.findOne({ $or: [{ logoPublicId: publicId }, { logoUrl: mediaUrl }] } as never),
    Notification.collection.findOne({
      $or: [{ imageUrl: mediaUrl }, { link: mediaUrl }, { content: embeddedUrl }],
    } as never),
    AboutUs.collection.findOne({ $or: [{ imageUrl: mediaUrl }, { content: embeddedUrl }] } as never),
    Terms.collection.findOne({ content: embeddedUrl } as never),
    Faq.collection.findOne({ $or: [{ question: embeddedUrl }, { answer: embeddedUrl }] } as never),
    SocialLinks.collection.findOne({ "links.url": mediaUrl } as never),
  ]);

  return references.some(Boolean);
}

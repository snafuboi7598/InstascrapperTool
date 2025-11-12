/**
 * @file scrape.post.ts
 * @date 01-Sep-2024
 * @author Senthilnathan Karuppaiah
 * 
 * @description 
 * This Next.js API route scrapes posts from an Instagram profile using the Instagram GraphQL API.
 * It fetches the posts, processes the image data to base64, and returns the data in JSON format.
 * The API expects the profile ID and the number of posts to fetch as input.
 */

import dayjs from 'dayjs';
import { NextApiRequest, NextApiResponse } from 'next';

// Interface defining the structure of an Instagram post object
interface InstagramPost {
    id: number;
    text: string;
    thumbnail_src: string;
    display_url: string;
    shortcode: string;
    base64: string;
    created_at: string;
}

// Interface defining the structure of the response data
interface ResponseData {
    first: number;
    total: number;
    result?: any;
}

// Default export of the Next.js API route handler
export default async (req: NextApiRequest, res: NextApiResponse) => {
    // Extracting profile_id and the number of posts to fetch (first) from the request body
    const { profile_id, first } = req.body ?? {};

    // Basic validation
    if (!profile_id) {
        return res.status(400).json({
            error: "Profile ID is required and cannot be empty.",
            message: "Please provide a valid Instagram profile ID."
        });
    }

    // Array to store the processed Instagram posts
    let posts: InstagramPost[] = [];

    // Object to store the response data
    let response: ResponseData = {} as ResponseData;

    // Set default value for 'first' to 10 if it's null or undefined
    const numberOfPosts = typeof first === 'number' ? first : 10;

    // Constructing the URL using template literals to include the profile ID and the number of posts
    const url = `https://www.instagram.com/graphql/query/variables={"id":"${profile_id}","first":${numberOfPosts},"after":null}`;

    try {
        console.log('Requesting', url);

        // Fetching the data from the Instagram GraphQL API
        const resp = await fetch(url, {
            headers: {
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/90.0.4430.93 Safari/537.36",
            }
        });

        const contentType = resp.headers.get('content-type') || '';
        if (!resp.ok) {
            const text = await resp.text();
            console.error('Instagram fetch failed', resp.status, text.slice(0, 200));
            return res.status(502).json({ error: 'Failed to fetch from Instagram', status: resp.status });
        }

        if (!contentType.includes('application/json')) {
            const text = await resp.text();
            console.error('Unexpected content-type from Instagram:', contentType, text.slice(0, 200));
            return res.status(502).json({ error: 'Unexpected response from Instagram', contentType });
        }

        const result = await resp.json();
        console.log('Instagram result keys:', Object.keys(result || {}));

        const edges = result?.data?.user?.edge_owner_to_timeline_media?.edges ?? [];
        const total = result?.data?.user?.edge_owner_to_timeline_media?.count ?? 0;

        response.first = edges.length;
        response.total = total;

        // Helper function to fetch and convert image data to base64 format
        const getData = async (displayUrl: string): Promise<string> => {
            const r = await fetch(displayUrl);
            if (!r.ok) {
                throw new Error(`Failed to fetch image ${displayUrl}: ${r.status}`);
            }
            const arrayBuffer = await r.arrayBuffer();
            const buffer = Buffer.from(arrayBuffer);
            return buffer.toString('base64');
        };

        // Loop through the retrieved posts and process each one
        for (let i = 0; i < edges.length; i++) {
            const node = edges[i].node ?? {};
            const displayUrl = node.display_url as string | undefined;
            if (!displayUrl) continue; // skip if no image

            // Fetch the base64 encoded image data (catch per-image errors so one bad image doesn't break everything)
            let base64 = '';
            try {
                base64 = await getData(displayUrl);
            } catch (e) {
                console.error('Image fetch error', e);
            }

            // Safely get caption text if present
            const caption = node.edge_media_to_caption?.edges?.[0]?.node?.text ?? '';

            const post: InstagramPost = {
                id: i,
                text: caption,
                thumbnail_src: node.thumbnail_src ?? '',
                display_url: displayUrl,
                shortcode: node.shortcode ?? '',
                base64: base64,
                created_at: node.taken_at_timestamp ? dayjs.unix(node.taken_at_timestamp).format('DD-MMM-YYYY') : ''
            };

            posts.unshift(post);
        }

        response.result = posts;
        return res.status(200).json(response);
    } catch (err: any) {
        console.error('API handler error', err && err.stack ? err.stack : err);
        return res.status(500).json({ error: 'Internal server error', message: err?.message ?? String(err) });
    }
};

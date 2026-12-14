/*
 *  Copyright 2017 Alexey Andreev.
 *
 *  Licensed under the Apache License, Version 2.0 (the "License");
 *  you may not use this file except in compliance with the License.
 *  You may obtain a copy of the License at
 *
 *       http://www.apache.org/licenses/LICENSE-2.0
 *
 *  Unless required by applicable law or agreed to in writing, software
 *  distributed under the License is distributed on an "AS IS" BASIS,
 *  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *  See the License for the specific language governing permissions and
 *  limitations under the License.
 */

package org.teavm.classlib.java.util.zip;

import com.jcraft.jzlib.GZIPException;
import com.jcraft.jzlib.Inflater;
import com.jcraft.jzlib.JZlib;
import java.nio.ByteBuffer;
import java.util.Arrays;

public class TInflater {
    private static final int SCRATCH_SIZE = 65536;
    private static final byte[] EMPTY_BYTES = new byte[0];
    private static byte[] outScratch;

    private boolean finished;
    private boolean nowrap;
    int inLength;
    int inRead;
    private boolean needsDictionary;
    private Inflater impl;
    private byte[] inScratch;

    public TInflater() {
        this(false);
    }

    public TInflater(boolean noHeader) {
        nowrap = noHeader;
        try {
            impl = new Inflater(noHeader);
        } catch (GZIPException e) {
            // Do nothing
        }
    }

    private static byte[] outScratchBuffer(int want) {
        int need = Math.min(want, SCRATCH_SIZE);
        byte[] buf = outScratch;
        if (buf == null || buf.length < need) {
            int cap = buf == null ? 4096 : buf.length;
            while (cap < need) {
                cap <<= 1;
            }
            if (cap > SCRATCH_SIZE) {
                cap = SCRATCH_SIZE;
            }
            buf = new byte[cap];
            outScratch = buf;
        }
        return buf;
    }

    private byte[] inScratchBuffer(int need) {
        byte[] buf = inScratch;
        if (buf == null || buf.length < need) {
            int cap = buf == null ? 4096 : buf.length;
            while (cap < need) {
                cap <<= 1;
            }
            if (cap > SCRATCH_SIZE) {
                cap = SCRATCH_SIZE;
            }
            buf = new byte[cap];
            inScratch = buf;
        }
        return buf;
    }

    public void end() {
        inRead = 0;
        inLength = 0;
        impl = null;
        inScratch = null;
    }

    public boolean finished() {
        return finished;
    }

    public int getAdler() {
        if (impl == null) {
            throw new IllegalStateException();
        }
        return (int) impl.getAdler();
    }

    public long getBytesRead() {
        if (impl == null) {
            throw new IllegalStateException();
        }
        return impl.getTotalIn();
    }

    public long getBytesWritten() {
        if (impl == null) {
            throw new IllegalStateException();
        }
        return impl.getTotalOut();
    }

    public int getRemaining() {
        return inLength - inRead;
    }

    public int getTotalIn() {
        return (int) getBytesRead();
    }

    public int getTotalOut() {
        return (int) getBytesWritten();
    }

    public int inflate(byte[] buf) throws TDataFormatException {
        return inflate(buf, 0, buf.length);
    }

    /**
     * Added for the browser port (CompressionDecoder). jzlib only speaks byte[],
     * so this uses the backing array directly when available and advances the
     * buffer's position by what was produced, which is the contract the caller measures.
     */
    public int inflate(ByteBuffer output) throws TDataFormatException {
        if (output.isReadOnly()) {
            throw new java.nio.ReadOnlyBufferException();
        }
        int len = output.remaining();
        if (len == 0) {
            return 0;
        }
        if (output.hasArray()) {
            int pos = output.position();
            int produced = inflate(output.array(), output.arrayOffset() + pos, len);
            output.position(pos + produced);
            return produced;
        }
        byte[] scratch = outScratchBuffer(len);
        int total = 0;
        while (total < len) {
            int chunk = Math.min(len - total, scratch.length);
            int produced = inflate(scratch, 0, chunk);
            if (produced > 0) {
                output.put(scratch, 0, produced);
                total += produced;
            }
            if (produced == 0 || finished || needsDictionary) {
                break;
            }
        }
        return total;
    }

    public int inflate(byte[] buf, int off, int nbytes) throws TDataFormatException {
        // avoid int overflow, check null buf
        if (off > buf.length || nbytes < 0 || off < 0 || buf.length - off < nbytes) {
            throw new ArrayIndexOutOfBoundsException();
        }

        if (impl == null) {
            throw new IllegalStateException();
        }

        long lastInSize = impl.total_in;
        long lastOutSize = impl.total_out;
        boolean neededDict = needsDictionary;
        needsDictionary = false;
        impl.setOutput(buf, off, nbytes);

        int errCode = impl.inflate(0);
        switch (errCode) {
            case JZlib.Z_OK:
                break;
            case JZlib.Z_NEED_DICT:
                needsDictionary = true;
                break;
            case JZlib.Z_STREAM_END:
                finished = true;
                break;
            case JZlib.Z_BUF_ERROR:
                // zlib's "no progress was possible", not a failure (mirrors TDeflater): returned
                // when input is exhausted (e.g. raw-deflate entry finished at exact output boundary
                // before the caller feeds a dummy trailer byte) or when output length is 0.
                // java.util.zip.Inflater returns 0 here so callers inspect finished()/needsInput().
                break;
            default:
                throw new TDataFormatException("Error occurred: " + errCode);
        }

        if (needsDictionary && neededDict) {
            throw new TDataFormatException();
        }

        inRead += impl.total_in - lastInSize;
        return (int) (impl.total_out - lastOutSize);
    }

    public boolean needsDictionary() {
        return needsDictionary;
    }

    public boolean needsInput() {
        return inRead == inLength;
    }

    public void reset() {
        if (impl == null) {
            throw new NullPointerException();
        }
        finished = false;
        needsDictionary = false;
        inLength = 0;
        inRead = 0;
        impl.init(nowrap);
    }

    public void setDictionary(byte[] buf) {
        setDictionary(buf, 0, buf.length);
    }

    public void setDictionary(byte[] buf, int off, int nbytes) {
        if (impl == null) {
            throw new IllegalStateException();
        }
        // avoid int overflow, check null buf
        if (off <= buf.length && nbytes >= 0 && off >= 0 && buf.length - off >= nbytes) {
            if (off > 0) {
                buf = Arrays.copyOfRange(buf, off, buf.length);
            }
            impl.setDictionary(buf, nbytes);
        } else {
            throw new ArrayIndexOutOfBoundsException();
        }
    }
    public void setInput(byte[] buf) {
        setInput(buf, 0, buf.length);
    }

    /** Consumes the buffer's remaining bytes, leaving position == limit. */
    public void setInput(ByteBuffer input) {
        if (impl == null) {
            throw new IllegalStateException();
        }
        int len = input.remaining();
        if (len == 0) {
            setInput(EMPTY_BYTES, 0, 0);
            return;
        }
        if (input.hasArray()) {
            int pos = input.position();
            setInput(input.array(), input.arrayOffset() + pos, len);
            input.position(pos + len);
            return;
        }
        byte[] scratch = len <= SCRATCH_SIZE ? inScratchBuffer(len) : new byte[len];
        input.get(scratch, 0, len);
        setInput(scratch, 0, len);
    }

    public void setInput(byte[] buf, int off, int nbytes) {
        if (impl == null) {
            throw new IllegalStateException();
        }
        // avoid int overflow, check null buf
        if (off <= buf.length && nbytes >= 0 && off >= 0 && buf.length - off >= nbytes) {
            inRead = 0;
            inLength = nbytes;
            impl.setInput(buf, off, nbytes, false);
        } else {
            throw new ArrayIndexOutOfBoundsException();
        }
    }
}

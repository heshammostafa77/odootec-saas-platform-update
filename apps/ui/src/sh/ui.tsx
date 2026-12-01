// shadcn/ui-style primitives (copied-in source, owned by this repo). Classes carry the tw: prefix.
import type {AnchorHTMLAttributes,ButtonHTMLAttributes,HTMLAttributes,ReactNode} from 'react';
import {cva,type VariantProps} from 'class-variance-authority';
import {clsx,type ClassValue} from 'clsx';
import {extendTailwindMerge} from 'tailwind-merge';
const merge=extendTailwindMerge({prefix:'tw'});
export const cn=(...inputs:ClassValue[])=>merge(clsx(inputs));

export const buttonVariants=cva('tw:inline-flex tw:items-center tw:justify-center tw:gap-2 tw:whitespace-nowrap tw:rounded-lg tw:text-sm tw:font-semibold tw:h-9 tw:px-4 tw:transition-colors tw:no-underline',
 {variants:{variant:{default:'tw:bg-primary tw:text-primary-foreground hover:tw:opacity-90',outline:'tw:border tw:border-input tw:bg-card tw:text-foreground hover:tw:bg-muted'}},defaultVariants:{variant:'default'}});
export function ButtonLink({className,variant,...props}:AnchorHTMLAttributes<HTMLAnchorElement>&VariantProps<typeof buttonVariants>){return <a className={cn(buttonVariants({variant}),className)} {...props}/>;}

export function Card({className,...props}:HTMLAttributes<HTMLDivElement>){return <div className={cn('tw:rounded-xl tw:border tw:border-border tw:bg-card tw:text-foreground tw:shadow-sm',className)} {...props}/>;}
export function Avatar({children,className}:{children:ReactNode;className?:string}){return <span aria-hidden="true" className={cn('tw:inline-flex tw:size-14 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-xl tw:bg-ok-bg tw:text-2xl tw:font-semibold tw:text-ok',className)}>{children}</span>;}

const dot={ok:'tw:bg-ok',info:'tw:bg-info',warn:'tw:bg-warn',bad:'tw:bg-bad',mute:'tw:bg-mute'};
export function StatusDot({tone,busy}:{tone:keyof typeof dot;busy?:boolean}){return <span aria-hidden="true" className={cn('tw:inline-block tw:size-2 tw:shrink-0 tw:rounded-full',dot[tone],busy&&'tw:animate-pulse')}/>;}

const tones={ok:'tw:bg-ok-bg tw:text-ok',info:'tw:bg-info-bg tw:text-info',warn:'tw:bg-warn-bg tw:text-warn',bad:'tw:bg-bad-bg tw:text-bad',mute:'tw:bg-muted tw:text-muted-foreground'};
// Portal tones (branch status: ok|info|warn|bad|mute; history: passed|failed|pending|warning|idle).
const alias:Record<string,keyof typeof tones>={passed:'ok',failed:'bad',pending:'info',warning:'warn',idle:'mute',success:'ok',ready:'ok',danger:'bad',error:'bad'};
export const toneOf=(tone:string):keyof typeof tones=>(tone in tones?tone:alias[tone]||'mute') as keyof typeof tones;
export function Badge({tone,className,children,...props}:{tone:string;className?:string;children:ReactNode}&Omit<HTMLAttributes<HTMLSpanElement>,'children'>){
 return <span className={cn('tw:inline-flex tw:items-center tw:gap-1.5 tw:whitespace-nowrap tw:rounded-full tw:px-2.5 tw:py-0.5 tw:text-xs tw:font-semibold',tones[toneOf(tone)],className)} {...props}>{children}</span>;
}
export function Button({className,variant,...props}:ButtonHTMLAttributes<HTMLButtonElement>&VariantProps<typeof buttonVariants>){
 return <button type="button" className={cn(buttonVariants({variant}),'disabled:tw:opacity-50 disabled:tw:pointer-events-none',className)} {...props}/>;
}
